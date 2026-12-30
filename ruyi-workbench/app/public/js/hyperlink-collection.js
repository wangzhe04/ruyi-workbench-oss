// The index spans the folder. Load full receipts only for visible cards and opened versions.
import { el } from './util.js';
import { text, note, button, date, feedback, opName } from './hyperlink-controls.js';
import { rows, refRun, plain } from './hyperlink-core.js';
import { workTitle } from './work-names.js';
import { fillPictures } from './hyperlink-pictures.js';
import { collectSeries, canJoin, compareSet } from './hyperlink-versions.js';

const words=(key,values)=>text('versions.'+key,values);
const version=v=>words('one',{n:v.version});
const chosen=v=>v.group.chosen===v;
const label=v=>version(v)+(chosen(v)?' · '+words('chosen'):'');
export const change=v=>plain(v.work?.change) || plain(v.work?.said,160);
export const editionTitle=(v,row)=>v.group.name || plain(row?.name,40) || (row?opName(row):text('task'));
export const editionRow=(v,row)=>({...row,work:{...row.work,name:v.group.name,n:1,edition:words('file',{n:v.version})}});
export const fileEdition=(query,v,row,edition)=>query('select',{track:'library',ref:row.ref,run:row.run,digest:row.digest,
  expectedRevision:row.catalog.revision,expectedFiling:v.filing,work:{edition:{...edition,number:v.group.number,version:v.version}}});
const pageSize=24;

async function drawPictures(pics,s,group,{panel,shell,end,id},cached) {
  const {sessionId,query,current}=shell, alive=()=>!s.aborted && current();
  const targets=new Map(), thumbnails=new Map();
  for (const [node,row] of pics) {
    if (!targets.has(row)) targets.set(row,[]);
    targets.get(row).push(node);
    if (node.closest('.hl-version')) thumbnails.set(row,node);
  }
  const all=[...targets.keys()];
  for (let i=0;i<all.length && alive();i+=24) {
    await fillPictures(all.slice(i,i+24),{thumbOf:row=>targets.get(row),panel,sessionId,query,signal:s,current,end});
  }
  if (id!=='motion' || shell.away() || !group || group.versions.length<2 || !alive()) return;
  try {
    const {versionPictures}=await import('./hyperlink-look.js');
    await versionPictures(group.versions.map(v=>cached.get(v)),sessionId,s,(row,url)=>{
      const thumb=thumbnails.get(row);
      if (!thumb || !url || !alive()) return;
      thumb.replaceChildren(Object.assign(el('img'),{alt:'',src:url}));
      thumb.classList.add('hl-drawn');
    });
  } catch { /* Keep the ordinary covers. */ }
}

function collectionThumbnails(motion,panel,cached) {
  function picture(v,pics) {
    const thumb=el('span','hl-thumb');
    thumb.dataset.kind=motion?'motion':panel.kindOf(cached.get(v));
    thumb.setAttribute('aria-hidden','true');
    pics.set(thumb,cached.get(v));
    return thumb;
  }
  function little(v,pics,action,cls='hl-version') {
    const b=button('',action,cls), lines=el('span','hl-story-lines');
    b.dataset.version=String(v.version);
    lines.append(el('strong','',label(v)));
    if (v.source?.group===v.group) lines.append(el('small','',words('from',{n:v.source.version})));
    if (change(v)) lines.append(el('span','',change(v)));
    if (v.work?.change && v.work?.said) lines.append(el('small','',text('name.said',{said:plain(v.work.said,160)})));
    if (v.fileName) lines.append(el('small','',words('taken',{file:v.fileName})));
    b.append(picture(v,pics),lines);
    b.title=date(v.at);
    return b;
  }
  return {picture,little};
}

export async function mountCollection(section,ctx) {
  const {series,panel,shell,signal,above,making,data,id,list,wish,filtered,onlyRun,search,activate}=ctx;
  const {query,current,sessionId,memory}=shell, motion=id==='motion', profile=motion?{}:{profile:id};
  const {works,byRef}=collectSeries(series), groups=works.filter(g=>g.profile===id);
  ctx.worksCount?.(groups.length);
  const cached=new Map(), matches=new Map();
  const remember=(row,hit=false)=>{
    const item=byRef.get(row.ref);
    if (!item || item.sha256!==row.sha256 || !panel.valid(row)) return;
    cached.set(item,row);
    if (hit && !matches.has(item.group)) matches.set(item.group,item);
  };
  list.forEach(row=>remember(row,true));
  if (filtered) for (let offset=wish.offset+wish.limit;offset<data.total;offset+=40) {
    const more=await query('library',{...wish,offset,limit:40},signal);
    for (const row of rows(more.items)) remember(row,true);
  }
  const host=el('div','hl-collection');
  section.append(host);
  const control=(key,fn,caption=words(key))=>{
    const b=button(caption,fn);
    b.dataset.edition=key;
    return b;
  };
  const waiting=new Set();
  let progress={making:rows(data.making,16),ready:[]};
  making?.addEventListener('hl-progress',event=>{ progress=event.detail; },{signal});
  let active=byRef.get(ctx.active), unfolded=null, page=0, range=ctx.range, changed=false;
  // Keep the open player and its edits. Read the new versions when returning to the wall.
  ctx.onKept?.(async()=>{ if (active) changed=true; else await shell.refresh(); });
  const alive=s=>!s.aborted && current();
  const allowed=()=>shell.renaming().renames;
  const focus=node=>node?.focus({preventScroll:true});
  const fail=(e,s)=>{ if (alive(s)) { feedback(host,e.detail || e); host.append(button(text('retry'),shell.refresh)); } };
  function reset(detail) {
    const child=shell.newDetail();
    above.hidden=detail;
    host.replaceChildren();
    section.scrollTop=0;
    host.scrollTop=0;
    host.classList.toggle('hl-open-work',detail);
    return child;
  }
  const title=v=>editionTitle(v,cached.get(v));
  const number=v=>words('number',{n:v.group.number});
  const caption=v=>number(v)+' '+title(v);
  const rowOf=v=>editionRow(v,cached.get(v));
  async function load(items,s) {
    const missing=[...new Set(items)].filter(v=>!cached.has(v));
    while (missing.length) {
      const pieces=missing.splice(0,40).map(v=>v.ref);
      const page=await query('library',{...profile,pieces,limit:40},s);
      for (const row of rows(page.items)) remember(row);
    }
    if (items.some(v=>!cached.has(v))) throw Object.assign(Error(),{detail:{code:'rlink.stale'}});
  }
  const {picture,little}=collectionThumbnails(motion,panel,cached);
  async function wall(back,restore=false) {
    const s=reset(false), pics=new Map();
    active=null;
    activate('');
    if (changed) return shell.refresh();
    const chosenOnly=!!memory.chosenOnly, bar=el('div','hl-tools hl-wall-tools');
    const toggle=control('only',()=>{ memory.chosenOnly=!chosenOnly; page=0; wall(null,true); });
    toggle.setAttribute('aria-pressed',String(chosenOnly));
    bar.append(toggle);
    host.append(bar);
    const restrict=onlyRun || filtered && Object.keys(wish).some(k=>!['offset','limit','query','profile'].includes(k));
    const shown=groups.filter(g=>(!chosenOnly || g.chosen) && (!restrict || matches.has(g)));
    if (!shown.includes(unfolded)) unfolded=null;
    ctx.resultCount?.(filtered?shown.filter(g=>matches.has(g)).length:shown.length);
    const first=new Map();
    for (const group of shown) if (!first.has(group.thread)) first.set(group.thread,group.versions[0].at);
    shown.sort((a,b)=>Number(b.here)-Number(a.here) || first.get(b.thread)-first.get(a.thread) || a.thread.localeCompare(b.thread) || a.number-b.number);
    const target=back?.group || (filtered && !restore && shown.find(g=>matches.has(g)));
    if (target && shown.includes(target)) page=Math.floor(shown.indexOf(target)/pageSize);
    if (page*pageSize>=shown.length) page=0;
    const batch=shown.slice(page*pageSize,(page+1)*pageSize);
    const face=g=>filtered && matches.get(g) || g.cover;
    if (!batch.length) { bar.append(note(words('none'))); focus(toggle); return; }
    if (shown.length>pageSize) {
      const move=delta=>{ page+=delta; unfolded=null; wall(null,true); };
      const prev=button(text('prevPage'),()=>move(-1)), next=button(text('nextPage'),()=>move(1));
      prev.disabled=!page;
      next.disabled=(page+1)*pageSize>=shown.length;
      bar.append(prev,note(text('page',{page:page+1,total:Math.ceil(shown.length/pageSize)})),next);
    }
    try {
      await load([...batch.map(face),...unfolded?.versions || []],s);
      if (!alive(s)) return;
      let grid,thread,restoreNode;
      for (const g of batch) {
        const v=face(g), row=rowOf(v);
        if (!grid || thread!==g.thread) {
          thread=g.thread;
          if (first.size>1 || v.work?.elsewhere) host.append(el('h4','hl-heading',plain(v.work?.elsewhere,40) || words(g.here?'here':'other')));
          grid=el('div','hl-wall'+(shown.length>18?' hl-dense':''));
          host.append(grid);
        }
        const cell=el('div','hl-piece'), card=button('',()=>open(v),'hl-card');
        if (filtered && !matches.has(g)) cell.classList.add('hl-unmatched');
        card.dataset.number=String(g.number);
        card.title=plain(v.work?.said,160);
        const line=el('span','hl-piece-line');
        line.append(el('span','hl-id',number(v)),el('strong','',title(v)));
        if (chosen(v)) line.append(el('small','',words('chosen')));
        card.append(picture(v,pics),line);
        if (g.versions.length>1 && change(v)) card.append(el('span','hl-sub',change(v)));
        for (const part of panel.entry(row)) if (part.classList.contains('hl-badge')) card.append(part);
        panel.labels(card,row);
        cell.append(card);
        grid.append(cell);
        if (g===back?.group) restoreNode=card;
        if (g.versions.length<2) continue;
        const fold=control('unfold',()=>{ unfolded=unfolded===g?null:g; wall(v,true); },words('count',{n:g.versions.length}));
        fold.setAttribute('aria-expanded',String(unfolded===g));
        fold.setAttribute('aria-label',caption(v)+' · '+fold.textContent);
        cell.append(fold);
        if (restore && g===back?.group) restoreNode=fold;
        if (unfolded===g) {
          const strip=el('div','hl-unfold');
          for (const item of g.versions) strip.append(little(item,pics,()=>open(item)));
          grid.append(strip);
        }
      }
      drawPictures(pics,s,unfolded,ctx,cached);
      if (restoreNode) { focus(restoreNode); restoreNode.scrollIntoView({block:'nearest'}); }
      else if (restore) focus(toggle);
    } catch (e) { fail(e,s); }
  }
  async function save(v,edition,s) {
    if (!alive(s) || !allowed() || waiting.has(v.group)) return;
    const row=cached.get(v);
    waiting.add(v.group);
    try {
      await fileEdition(query,v,row,edition);
      if (signal.aborted || !current()) return;
      if (s.aborted && active) { changed=true; return; }
      if (active?.group===v.group) activate(v.ref);
      await shell.refresh();
    } catch (e) {
      if (alive(s)) shell.say(words('failed'));
    } finally { waiting.delete(v.group); }
  }
  function use(v,s,comparing=false) {
    const action=chosen(v) && !comparing?'clear':'use';
    return control(action,()=>save(v,{action},s),words(action,{n:v.version}));
  }
  async function open(v) {
    const s=reset(true), group=v.group, pics=new Map();
    active=v;
    activate(v.ref);
    const top=el('div','hl-tools hl-work-top'), back=control('back',()=>onlyRun?search({}):wall(v));
    const titleLine=el('strong','',caption(v)+' · '+label(v));
    const loading=note(text('file.loading'));
    loading.setAttribute('role','status');
    top.append(back,titleLine,loading);
    host.append(top);
    focus(back);
    try {
      await load(group.versions,s);
      if (!alive(s)) return;
      loading.remove();
      if (shell.compareRef===v.ref) {
        shell.compareRef=null;
        if (group.versions.length>1) return compare(compareSet(group,v));
      }
      if (group.versions.length>1) top.append(control('compare',()=>compare(compareSet(group,v))));
      const row=rowOf(v), split=el('div','hl-work-body'), pane=el('div','hl-pane'), story=el('aside','hl-story');
      host.append(split);
      split.append(pane,story);
      if (allowed() && row.digest && !row.catalog?.unavailable) top.append(use(v,s));
      const choose=ref=>{
        if (!alive(s)) return;
        const next=byRef.get(ref);
        if (next?.group.profile===id) open(next);
        else if (motion) shell.openClip(ref); else shell.openFile(id,ref,refRun(ref));
      };
      const local=Object.create(shell);
      for (const key of ['pinned','pickedFrame']) Object.defineProperty(local,key,{get:()=>shell[key],set:value=>{ shell[key]=value; }});
      // A pinned pair replaces the player. Its A/B buttons and the story still belong to the open work.
      let player;
      local.newDetail=()=>{ player?.abort(); player=new AbortController(); return player.signal; };
      s.addEventListener('abort',()=>player?.abort(),{once:true});
      // An edit to the labels should leave the player and any unsaved fields in place.
      local.renaming=()=>({...shell.renaming(),changed:fresh=>{
        if (signal.aborted || fresh.ref!==row.ref) return;
        cached.set(v,fresh);
        if (fresh.work?.by==='user') group.name=workTitle(fresh.work);
        fresh.work={...fresh.work,edition:words('file',{n:v.version})};
        titleLine.textContent=caption(v)+' · '+label(v);
      }});
      if (allowed()) local.taken=file=>save(v,{action:'take',file},s);
      if (motion) shell.take=row;
      panel.show(pane,row,local,{signal:local.newDetail(),editAllowed:data.editAllowed===true,choose,range});
      range=null;
      const versions=el('div','hl-story-list');
      story.append(el('h4','hl-heading',words('story')));
      const last=group.versions.filter(item=>item.fileName).sort((a,b)=>b.takenAt-a.takenAt)[0];
      if (chosen(v) && last && last!==v) {
        const kind=motion?(/\.glb$/i.test(last.fileName)?'glb':'master'):'file';
        const take=pane.querySelector('[data-download="'+kind+'"]');
        story.append(note(words('previous',{n:last.takenVersion})));
        if (take && !take.disabled) story.append(control('download',()=>take.click()));
      }
      story.append(versions);
      const running=el('div','hl-tools');
      function showProgress() {
        running.replaceChildren();
        for (const job of [...progress.making,...progress.ready]) {
          if (byRef.get(job.work?.from?.ref)?.group!==group) continue;
          const done=progress.ready.includes(job);
          running.append(button(done?text('making.ready'):words('working'),()=>done?shell.refresh():shell.record(job.run)));
        }
      }
      if (making) {
        versions.append(running);
        showProgress();
        making.addEventListener('hl-progress',showProgress,{signal:s});
      }
      for (const item of [...group.versions].reverse()) {
        const b=little(item,pics,()=>open(item));
        if (item===v) b.setAttribute('aria-current','true');
        versions.append(b);
      }
      if (allowed() && !row.catalog?.unavailable) {
        const options=el('div','hl-tools hl-filing');
        if (group.versions.length>1) options.append(control('split',()=>save(v,{action:'split'},s)));
        const others=groups.filter(g=>canJoin(group,g));
        if (others.length) {
          const select=el('select');
          select.setAttribute('aria-label',words('join'));
          select.add(new Option(words('another'),''));
          for (const other of others) select.add(new Option(caption(other.cover),other.cover.ref));
          const join=control('join',()=>save(v,{action:'join',ref:select.value},s));
          join.disabled=true;
          select.onchange=()=>{ join.disabled=!select.value; };
          options.append(select,join);
        }
        story.append(options);
      }
      drawPictures(pics,s,group,ctx,cached);
    } catch (e) { fail(e,s); }
  }
  async function compare(items) {
    const s=reset(true), pics=new Map(), group=active.group;
    const top=el('div','hl-tools hl-work-top'), stage=el('div','hl-compare-stage'), facts=el('div','hl-compare-facts'), swap=el('div','hl-unfold');
    const back=control('back',()=>open(active),caption(active));
    top.append(back,el('strong','',words('compare')));
    swap.setAttribute('role','group');
    swap.setAttribute('aria-label',words('swap'));
    host.append(top,stage,facts,swap);
    focus(back);
    for (const v of group.versions) {
      const b=little(v,pics,()=>{
        const next=items.includes(v)?items.filter(i=>i!==v):[...items.slice(-2),v];
        if (next.length>=2) compare(next);
      });
      b.setAttribute('aria-pressed',String(items.includes(v)));
      b.disabled=items.length===2 && items.includes(v);
      swap.append(b);
    }
    drawPictures(pics,s,group,ctx,cached);
    try {
      const {showVersions}=await import('./hyperlink-compare.js');
      if (!alive(s)) return;
      await showVersions(stage,facts,items.map(v=>({row:rowOf(v),label:label(v),short:version(v),version:v.version,note:change(v),use:allowed() && !cached.get(v).catalog?.unavailable?use(v,s,true):null})),
        {signal:s,sessionId,current,query,panel,motion:motion && !shell.away(),open:i=>open(items[i])});
    } catch (e) { fail(e,s); }
  }
  host.addEventListener('keydown',event=>{
    if (event.altKey || event.ctrlKey || event.metaKey || event.isComposing || event.target.closest('input,select,textarea,video,audio,.ms,[contenteditable]')) return;
    if (active && /^[1-9]$/.test(event.key)) {
      const v=active.group.versions.find(v=>v.version===Number(event.key));
      if (v) { event.preventDefault(); open(v); }
    }
    if (event.key==='Escape' && active) {
      event.stopPropagation();
      event.preventDefault();
      if (host.querySelector('.hl-compare-stage')) open(active);
      else if (onlyRun) search({}); else wall(active);
    }
  });
  if (active && active.group.profile===id) return open(active);
  return wall(null,false);
}
