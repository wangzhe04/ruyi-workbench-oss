// A magnifiable frame ruler and an independent strip of edit points. Zooming never changes
// the player's loop, a drag's reach, or the source frame numbers passed to the editor.
import { clamp } from './motion-stage-math.js';

// Use whole frames at all magnifications and keep room for both end labels.
export function frameTicks(first,end,width) {
  if (first===end) return [first];
  const space=(end-first)*46/Math.max(1,width), base=10**Math.floor(Math.log10(space));
  const step=Math.max(1,Math.ceil(base*[1,2,5,10].find(n=>n*base>=space)));
  const out=[first];
  for (let n=Math.ceil((first+space)/step)*step;n<=end-space;n+=step) out.push(n);
  return [...out,end];
}

export function createTimeline({last,seek,choose,span,retime,pause,busy=()=>false,canRetime=()=>true,el,words,signal,doc,win}) {
  const root=el('div','md-time'), tools=el('div','md-time-tools'), readout=el('span','md-time-now'), count=el('span','md-time-count');
  const plot=el('div','md-time-plot'), ruler=el('div','md-time-ruler'), lane=el('div','md-time-lane');
  const band=el('span','md-time-span'), markers=el('div','md-time-points'), head=el('span','md-time-head'), ghost=el('span','md-time-ghost');
  const page=doc || root.ownerDocument, view=win || page?.defaultView || globalThis.window;
  const text=(key,values)=>words('timeline.'+key,values);
  let frame=0, first=0, end=last, chosen=null, ordered=[], owner=null, signature='';
  const minimum=Math.min(6,last), percent=f=>100*(f-first)/Math.max(1,end-first)+'%';
  const blocked=()=>owner || busy() || signal?.aborted;
  const selected=row=>row===chosen || !!chosen?.id && row.id===chosen.id;
  const label=(node,value)=>{ node.title=value; node.setAttribute('aria-label',value); };
  const control=(name,caption,action,shortcut)=>{
    const b=el('button','md-time-tool',caption);
    b.type='button'; b.dataset.time=name;
    label(b,text(name));
    if (shortcut) { b.setAttribute('aria-keyshortcuts',shortcut); b.title+=' · '+shortcut; }
    b.addEventListener('click',()=>{
      if (blocked()) return;
      const focused=page?.activeElement===b;
      action();
      if (focused && b.disabled) ruler.focus({preventScroll:true});
    });
    return b;
  };
  const prev=control('previous','‹ ◆',()=>jump(-1),'Shift+ArrowLeft'), next=control('next','◆ ›',()=>jump(1),'Shift+ArrowRight');
  const minus=control('zoomOut','−',()=>zoom(2),'-'), plus=control('zoomIn','+',()=>zoom(.5),'+');
  const fit=control('fit',text('fit'),()=>{
    if (!chosen) return;
    const [a,b]=span(chosen);
    if (frame<a || frame>b) choose(chosen);
    range(a,b);
  });
  const all=control('all',text('all'),()=>range(0,last),'0');
  const extent=el('span','md-time-extent');
  extent.setAttribute('aria-hidden','true');
  fit.append(extent);
  root.setAttribute('role','group');
  root.setAttribute('aria-label',text('title'));
  ruler.tabIndex=0;
  ruler.setAttribute('role','slider');
  ruler.setAttribute('aria-valuemin','0');
  ruler.setAttribute('aria-valuemax',String(last));
  label(ruler,text('scrub'));
  for (const item of [head,band,ghost]) item.setAttribute('aria-hidden','true');
  ghost.hidden=true;
  const input=el('input','md-time-frame');
  input.type='number'; input.required=true; input.min=0; input.max=last; input.step=1;
  input.dataset.time='frame';
  label(input,text('frame'));
  input.addEventListener('focus',()=>{ if (!blocked()) pause?.(); });
  function submit() {
    if (blocked() || !input.reportValidity()) return false;
    const f=input.valueAsNumber;
    if (f!==frame) { seek(f); at(f); }
    return true;
  }
  input.addEventListener('change',submit);
  input.addEventListener('keydown',e=>{
    e.stopPropagation();
    if (e.isComposing || e.keyCode===229) return;
    if (e.key==='Enter') {
      e.preventDefault();
      if (submit()) ruler.focus({preventScroll:true});
    } else if (e.key==='Escape') {
      e.preventDefault(); input.value=String(frame); ruler.focus({preventScroll:true});
    }
  });
  tools.append(prev,input,readout,next,count,minus,plus,fit,all);
  lane.append(band,markers,ghost);
  plot.append(ruler,lane,head);
  root.append(tools,plot);

  // Stable order includes two different parts edited on the same frame.
  function neighbour(direction) {
    const index=chosen?.frame===frame?ordered.findIndex(selected):-1;
    if (index>=0) return ordered[index+direction];
    return direction<0?ordered.findLast(row=>row.frame<=frame):ordered.find(row=>row.frame>=frame);
  }
  function jump(direction) {
    const row=neighbour(direction);
    if (!row || blocked()) return false;
    choose(row);
    return true;
  }
  function range(a,b) {
    const width=clamp(Math.round(b-a),minimum,last);
    first=clamp(Math.round((a+b-width)/2),0,last-width);
    end=first+width;
    draw();
  }
  function zoom(factor,pointerX) {
    const width=clamp(Math.round((end-first)*factor),minimum,last);
    if (!Number.isFinite(pointerX)) {
      range(frame-width/2,frame+width/2);
      return;
    }
    // Magnify the point under the mouse, even when the playhead is off screen.
    const box=ruler.getBoundingClientRect();
    const ratio=clamp((pointerX-box.left)/Math.max(1,box.width),0,1);
    const start=first+ratio*(end-first-width);
    range(start,start+width);
  }
  function scale() {
    ruler.replaceChildren(...frameTicks(first,end,ruler.clientWidth || 400).map(f=>{
      const tick=el('span','md-time-tick',String(f));
      tick.setAttribute('aria-hidden','true');
      tick.style.left=percent(f);
      return tick;
    }));
  }
  function position() {
    head.hidden=frame<first || frame>end;
    head.style.left=percent(clamp(frame,first,end));
    const now=words('at',{frame});
    if (input.dataset.frame!==String(frame)) {
      input.dataset.frame=String(frame);
      input.value=String(frame);
    }
    ruler.setAttribute('aria-valuenow',String(frame));
    ruler.setAttribute('aria-valuetext',chosen?.frame===frame?now+' · '+words('part.'+chosen.part):now);
    if (ghost.hidden) readout.textContent=now;
    prev.disabled=!neighbour(-1);
    next.disabled=!neighbour(1);
  }
  function draw() {
    root.dataset.first=String(first);
    root.dataset.last=String(end);
    scale();
    minus.disabled=all.disabled=first===0 && end===last;
    plus.disabled=end-first<=minimum;
    fit.disabled=!chosen;
    extent.hidden=!chosen;
    fit.title=text('fit');
    fit.setAttribute('aria-description','');
    count.textContent=text('count',{n:ordered.length});
    band.hidden=true;
    if (chosen) {
      const [a,b]=span(chosen);
      const details=words('part.'+chosen.part)+' · '+words('span',{frame:chosen.frame,start:a,end:b});
      extent.textContent=a+'–'+b;
      fit.title+=' · '+details;
      fit.setAttribute('aria-description',details);
      band.hidden=b<first || a>end;
      band.style.left=percent(Math.max(a,first));
      band.style.right=100*(end-Math.min(end,b))/Math.max(1,end-first)+'%';
    }
    const groups=new Map(), focused=markers.contains(page?.activeElement);
    for (const row of ordered) {
      if (row.frame<first || row.frame>end) continue;
      if (!groups.has(row.frame)) groups.set(row.frame,[]);
      groups.get(row.frame).push(row);
    }
    const points=[];
    for (const [f,rows] of groups) {
      const marker=el('button','md-time-key'), index=rows.findIndex(selected);
      marker.type='button'; marker.style.left=percent(f);
      marker.dataset.timeFrame=String(f);
      marker.dataset.timePart=rows[Math.max(0,index)].part;
      marker.dataset.timeParts=rows.map(row=>row.part).join(' ');
      marker.dataset.count=String(rows.length);
      marker.setAttribute('aria-pressed',String(index>=0));
      const parts=rows.map(row=>words('part.'+row.part)).join(words('comma'));
      const which=rows.length>1 && index>=0?' · '+words('part.'+rows[index].part)+' '+(index+1)+'/'+rows.length:'';
      label(marker,words('at',{frame:f})+' · '+parts+which+' · '+text(rows.length>1?'cycle':'edit'));
      // Pointer selection is committed on release. A keyboard, screen reader or automation clicks directly.
      marker.addEventListener('click',e=>{ if (!e.pointerType && !blocked()) pick(f); });
      points.push(marker);
    }
    markers.replaceChildren(...points);
    if (focused) (points.find(p=>p.getAttribute('aria-pressed')==='true') || ruler).focus({preventScroll:true});
    position();
  }
  function pick(f) {
    const rows=ordered.filter(row=>row.frame===f);
    if (rows.length) choose(rows[(rows.findIndex(selected)+1)%rows.length]);
  }
  function at(value) {
    if (frame===value) return;
    frame=value;
    if (!owner && (frame<first || frame>end)) zoom(1); else position();
  }
  function paint({rows,chosen:selection,frame:value}) {
    ordered=rows.slice().sort((a,b)=>a.frame-b.frame);
    chosen=selection;
    const key=JSON.stringify([ordered.map(d=>[d.id,d.frame,d.part]),ordered.findIndex(selected),chosen && span(chosen)]);
    const rebuild=signature!==key;
    signature=key;
    if (rebuild) draw();
    at(value);
  }

  // Capture belongs to the strip, which survives a redraw. A diamond keeps its original offset
  // from the pointer. Only its ghost moves until release, including when a frame is occupied.
  function scrub(e) {
    const {left,width}=ruler.getBoundingClientRect();
    const value=Math.round(first+clamp((e.clientX-left)/Math.max(1,width),0,1)*(end-first));
    if (value!==frame) { seek(value); at(value); }
  }
  function finish(commit) {
    if (!owner) return;
    const {id,row,target,start}=owner;
    owner=null;
    try { plot.releasePointerCapture(id); } catch { /* already lost */ }
    ghost.hidden=true;
    root.classList.remove('md-time-moving');
    position();
    if (signal?.aborted || busy()) return;
    if (!row) {
      if (!commit && frame!==start) { seek(start); at(start); }
      return;
    }
    if (!commit || !ordered.includes(row) || row.frame!==start) return;
    if (target===null) pick(start);
    else if (target!==start && canRetime()) retime(row,target);
  }
  plot.addEventListener('pointerdown',e=>{
    if (blocked() || e.button || e.isPrimary===false) return;
    let marker=e.target.closest('.md-time-key'), row=null;
    const {left,width}=ruler.getBoundingClientRect();
    if (marker) {
      // Adjacent keys can have overlapping hit boxes. The nearest centre wins, regardless of paint order.
      const cursor=first+(e.clientX-left)/Math.max(1,width)*(end-first);
      let value=Number(marker.dataset.timeFrame);
      for (const d of ordered) {
        if (d.frame>=first && d.frame<=end && Math.abs(d.frame-cursor)<Math.abs(value-cursor)) value=d.frame;
      }
      row=ordered.find(d=>d.frame===value && selected(d)) || ordered.find(d=>d.frame===value);
      marker=markers.querySelector('[data-time-frame="'+value+'"]');
    }
    e.preventDefault(); e.stopPropagation();
    (marker || ruler).focus({preventScroll:true});
    pause?.();
    owner={row,id:e.pointerId,x:e.clientX,width:Math.max(1,width),start:row?.frame ?? frame,target:null};
    try { plot.setPointerCapture(e.pointerId); } catch { finish(false); return; }
    if (!row) scrub(e);
  });
  plot.addEventListener('pointermove',e=>{
    if (!owner || owner.id!==e.pointerId) return;
    if (!owner.row) { scrub(e); return; }
    const pixels=e.clientX-owner.x;
    if (!retime || !canRetime() || (owner.target===null && Math.abs(pixels)<3)) return;
    owner.target=clamp(owner.start+Math.round(pixels*(end-first)/owner.width),first,end);
    ghost.hidden=false;
    ghost.style.left=percent(owner.target);
    root.classList.add('md-time-moving');
    readout.textContent=text('target',{frame:owner.target});
  });
  for (const name of ['pointerup','pointercancel','lostpointercapture'])
    plot.addEventListener(name,e=>{ if (owner?.id===e.pointerId) finish(name==='pointerup'); });
  const cancel=()=>finish(false);
  view?.addEventListener('blur',cancel,{signal});
  view?.addEventListener('pagehide',cancel,{signal});
  root.addEventListener('focusout',e=>{ if (owner && !root.contains(e.relatedTarget)) cancel(); });
  page?.addEventListener('visibilitychange',()=>{ if (page.hidden) cancel(); },{signal});
  view?.addEventListener('keydown',e=>{
    if (!owner) return;
    if (e.key==='Escape') { e.preventDefault(); e.stopImmediatePropagation(); cancel(); }
    else if (e.key==='Tab') cancel();
    else if (!owner.row && /^(?:[grzdk0-9]|Delete| |[.,])$/i.test(e.key)) { e.preventDefault(); e.stopImmediatePropagation(); }
  },{capture:true,signal});
  view?.addEventListener('pointerdown',e=>{
    if (owner && owner.id!==e.pointerId) { e.preventDefault(); e.stopImmediatePropagation(); cancel(); }
  },{capture:true,signal});
  root.addEventListener('keydown',e=>{
    if (e.altKey || e.ctrlKey || e.metaKey || e.isComposing || e.defaultPrevented) return;
    const step=e.key==='ArrowLeft'?-1:e.key==='ArrowRight'?1:0;
    if (!step && !['Home','End','+','=','-','0'].includes(e.key)) return;
    e.preventDefault(); e.stopPropagation();
    if (blocked()) return;
    if (step && e.shiftKey) jump(step);
    else if (step || e.key==='Home' || e.key==='End') {
      const f=step?clamp(frame+step,0,last):e.key==='Home'?0:last;
      seek(f); at(f);
    } else if (e.key==='0') range(0,last);
    else zoom(e.key==='-'?2:.5);
  });
  plot.addEventListener('wheel',e=>{
    if (blocked() || !e.deltaY || !e.ctrlKey) return;
    e.preventDefault(); e.stopPropagation();
    zoom(e.deltaY>0?2:.5,e.clientX);
  },{passive:false});
  const observer=view?.ResizeObserver && new view.ResizeObserver(scale);
  observer?.observe(ruler);
  signal?.addEventListener('abort',()=>{ cancel(); observer?.disconnect(); },{once:true});
  return {root,paint,at,jump,get dragging() { return !!owner; }};
}
