// One edit's requested influence. Overlapping keys and joint limits are resolved by the engine, not this graph.
import { angleLimits, longestReach, defaultBezier, weightAt } from './motion-drag-model.js';
import { clamp } from './motion-stage-math.js';
import { frameTicks } from './motion-drag-timeline.js';

export const curveWeight=weightAt;

const round=n=>Math.round(n*1000)/1000;
const axes='xyz';
export function curveChannels(row) {
  if (row.angles) return Object.entries(angleLimits[row.part]).map(([key,[min,max]])=>({key,min,max,value:row.angles[key] ?? 0}));
  return [...(row.part==='body'?'xz':axes)].map(key=>{
    const i=axes.indexOf(key), from=row.from[i], floor=row.part==='hips' && key==='y'?.15:-999;
    return {key,value:round((row.position[i]-from)*100),min:Math.ceil((floor-from)*1e5)/1000,max:Math.floor((999-from)*1e5)/1000};
  });
}

// A free handle edits the weight shared by the channels, even if this channel is negative or zero.
// Include the full control polygon at cuts. Stripe the unplayable portions instead of shifting the handles.
function graph(row,last,value,frozen,wide) {
  const {frame,scope,reach}=row, left=scope!=='whole' && scope!=='until' && frame>0, right=scope!=='whole' && scope!=='onward' && frame<last;
  const free=!!row.bezier && (left || right), radius=Math.max(free?1:4,Math.ceil(reach*1.5)), full=wide || !left && !right;
  const start=frozen?.start ?? Math.min(full?0:Math.max(0,frame-radius),free && left?frame-reach:frame);
  const end=frozen?.end ?? Math.max(full?last:Math.min(last,frame+radius),free && right?frame+reach:frame);
  const high=Math.max(frozen?.high ?? Math.max(5,Math.ceil(Math.abs(value)*1.25)),Math.abs(value)*1.06);
  const x=f=>100*(f-start)/Math.max(1,end-start), y=w=>free?86-72*w:50-40*value*w/high;
  const a=x(frame), b=x(frame-reach), c=x(frame+reach), top=y(1), base=y(0), points={};
  const bezier=row.bezier || defaultBezier();
  function segment(side,first,lastPoint) {
    const [x1,y1,x2,y2]=bezier[side], dx=lastPoint[0]-first[0];
    const p=points[side+'1']={anchor:first,x:first[0]+dx*x1,y:y(y1)};
    const q=points[side+'2']={anchor:lastPoint,x:first[0]+dx*x2,y:y(y2)};
    return ' C'+[p.x,p.y,q.x,q.y,...lastPoint].join(' ');
  }
  const path=(left?'M0 '+base+' H'+b+segment('in',[b,base],[a,top]):'M0 '+top+' H'+a)+
    (right?segment('out',[a,top],[c,base])+' H100':' H100');
  return {start,end,high,left,right,x,y,path,free,points,base};
}

function createCurveFields(el,words,actions) {
  const root=el('details','md-curves'), summary=el('summary'), title=el('span','md-curve-title'), readout=el('span','md-curve-sample');
  const empty=el('div','md-curve-empty',words('curve.empty')), tools=el('div','md-curve-tools'), body=el('div','md-curve-body');
  const channel=el('select'), amount=el('input'), reach=el('input'), unit=el('span'), fade=el('label'), zoom=el('button','mini');
  const group=el('label','md-curve-field');
  summary.append(title,readout);
  root.append(summary,empty,body);
  if (actions) tools.append(actions);
  channel.dataset.curve='channel';
  channel.setAttribute('aria-label',words('curve.channel'));
  for (const [input,key] of [[amount,'amount'],[reach,'fade']]) {
    input.type='number'; input.required=true; input.dataset.curve=key;
    input.setAttribute('aria-label',words('curve.'+key));
  }
  amount.step='any';
  reach.min=1; reach.max=longestReach; reach.step='1';
  group.append(amount,unit);
  fade.append(el('span','',words('curve.fade')),reach);
  zoom.type='button'; zoom.dataset.curve='zoom';
  tools.append(channel,group,fade,zoom);
  return {root,summary,title,readout,empty,tools,body,channel,amount,reach,unit,fade,zoom};
}

function createHandleFields(el,words,canBezier) {
  const mode=el('select'), handle=el('select'), phase=el('input'), weight=el('input'), reset=el('button','mini',words('curve.reset'));
  const controls=el('div','md-curve-handles');
  for (const [input,key] of [[mode,'mode'],[handle,'handle'],[phase,'phase'],[weight,'weight'],[reset,'reset']]) {
    input.dataset.curve=key;
    input.setAttribute('aria-label',words('curve.'+(key==='weight'?'influence':key)));
  }
  for (const key of ['auto','free']) {
    const option=el('option','',words('curve.'+key)); option.value=key; option.disabled=key==='free' && !canBezier; mode.append(option);
  }
  reset.type='button';
  controls.append(handle);
  for (const [input,key] of [[phase,'phase'],[weight,'influence']]) {
    const wrap=el('label');
    input.type='number'; input.required=true; input.min=0; input.max=100; input.step='any';
    wrap.append(el('span','',words('curve.'+key)),input,el('span','','%'));
    controls.append(wrap);
  }
  controls.append(reset);
  return {mode,handle,phase,weight,reset,controls};
}

const slider=(node,text)=>{
  node.tabIndex=0;
  node.setAttribute('role','slider');
  node.setAttribute('aria-label',text);
};
const limits=(node,min,max,value)=>{
  node.setAttribute('aria-valuemin',String(min));
  node.setAttribute('aria-valuemax',String(max));
  node.setAttribute('aria-valuenow',String(value));
};

function graphScale(el,canvas) {
  const scale=el('div','md-curve-scale');
  scale.setAttribute('aria-hidden','true');
  canvas.append(scale);
  let previous='';
  return (g,last)=>{
    const key=[g.start,g.end,g.free?'weight':g.high].join('/');
    if (key===previous) return;
    previous=key;
    // The handle plane is in percentage weights. Smooth mode plots a signed displacement or angle.
    const levels=[0,1,2,3,4].map(i=>{
      const tick=el('span','md-curve-level');
      tick.dataset.value=g.free?(100-25*i)+'%':String(round((1-i/2)*g.high));
      tick.style.top=(g.free?g.y(1-i/4):10+20*i)+'%';
      return tick;
    });
    const frames=frameTicks(g.start,g.end,280).filter(f=>f>=0 && f<=last).map(f=>{
      const tick=el('span','md-curve-frame');
      tick.dataset.frame=String(f);
      tick.style.left=g.x(f)+'%';
      return tick;
    });
    scale.replaceChildren(...levels,...frames);
  };
}

function createChart(el,doc) {
  const canvas=el('div','md-curve-chart'), plot=el('div','md-curve-plot'), cursor=el('i','md-curve-cursor');
  const anchor=el('span','md-curve-anchor');
  anchor.setAttribute('aria-hidden','true');
  const svg=tag=>doc.createElementNS('http://www.w3.org/2000/svg',tag);
  const picture=svg('svg'), fill=svg('path'), line=svg('path');
  picture.setAttribute('viewBox','0 0 100 100');
  picture.setAttribute('preserveAspectRatio','none');
  picture.setAttribute('aria-hidden','true');
  line.setAttribute('vector-effect','non-scaling-stroke');
  picture.append(fill);
  const scale=graphScale(el,canvas);
  canvas.append(plot,picture,anchor,cursor);
  return {canvas,plot,cursor,anchor,svg,picture,fill,line,scale};
}

// Keep the live coordinates next to the handle without obscuring it at either edge.
function describeHandle(node,words,id,x,y,phase,weight) {
  const time=words('curve.phase')+' '+phase+'%', strength=words('curve.influence')+' '+weight+'%';
  node.dataset.caption=time+'\n'+strength;
  node.dataset.left=String(x>50);
  node.dataset.above=String(y>50);
  node.setAttribute('aria-valuetext',time+', '+strength);
  node.setAttribute('aria-description',words('curve.tangent'));
  node.title=words('curve.'+id)+' · '+words('curve.tangent');
}

function movedHandle({side,i},original,x,y) {
  const values=original[side].slice();
  // Limit time to this side of the other handle. Preserve exact values such as 1/3 on untouched axes.
  if (x!==values[i]) values[i]=clamp(Math.round(x*1e5)/1e5,i?values[0]:0,i?1:values[2]);
  if (y!==values[i+1]) values[i+1]=clamp(Math.round(y*1e5)/1e5,0,1);
  return {...original,[side]:values};
}

function dragHandle(t,{original,x,y,dx,dy},e) {
  const values=original[t.side], gain=e.shiftKey?.1:1;
  return movedHandle(t,original,values[t.i]+(e.clientX-x)*dx*gain,values[t.i+1]+(e.clientY-y)*dy*gain);
}

function sameHandle({side,i},a,b) {
  return a[side][i]===b[side][i] && a[side][i+1]===b[side][i+1];
}

function bindGraphSize({el,root,tools,words,blocked}) {
  const expand=el('button','mini');
  expand.type='button'; expand.dataset.curve='expand';
  expand.setAttribute('aria-keyshortcuts','Control+Space');
  tools.append(expand);
  // Resizing is independent of time zoom. Keep the same plot, playhead and active edit.
  function setExpanded(on) {
    root.dataset.expanded=String(on);
    expand.setAttribute('aria-pressed',String(on));
    expand.textContent=words(on?'curve.restore':'curve.expand');
    expand.title=expand.textContent+' · Ctrl+Space';
  }
  function toggleSize() {
    if (!root.open || blocked()) return;
    setExpanded(root.dataset.expanded!=='true');
    root.scrollIntoView?.({block:'nearest',inline:'nearest'});
  }
  setExpanded(false);
  expand.addEventListener('click',toggleSize);
  root.addEventListener('keydown',e=>{
    if (!e.ctrlKey || e.code!=='Space' || e.altKey || e.metaKey || e.shiftKey || e.defaultPrevented ||
        e.isComposing || e.keyCode===229 || e.target?.matches?.('input,select,textarea,[contenteditable]') ||
        !root.open || blocked()) return;
    e.preventDefault(); e.stopPropagation();
    if (!e.repeat) toggleSize();
  });
  return ()=>{ if (root.dataset.expanded==='true') setExpanded(false); };
}

// The editor owns the row, history and gesture snapshot. Keep the same grips mounted for all move events.
export function createDragCurves({el,words,gesture,frames,doc=document,pause,seek,edit,actions,canBezier=true}) {
  const {root,summary,title,readout,empty,tools,body,channel,amount,reach,unit,fade,zoom}=createCurveFields(el,words,actions);
  const last=frames-1;
  const keyName=key=>axes.includes(key)?key.toUpperCase():words('angle.'+key);
  const {canvas,plot,cursor,anchor,svg,picture,fill,line,scale}=createChart(el,doc);
  const leftLabel=el('span'), hint=el('span'), rightLabel=el('span'), footer=el('div','md-curve-footer');
  const {mode,handle,phase,weight,reset,controls}=createHandleFields(el,words,canBezier);
  footer.append(leftLabel,mode,hint,controls,rightLabel);
  body.append(tools,canvas,footer);
  let row, current, locked, field, drawing, held, selection='', wide=false, signature='', shown='';
  let scrubId=null;
  const resetSize=bindGraphSize({el,root,tools,words,blocked:()=>!row || gesture.active || scrubId!==null});
  const name=()=>words('part.'+row.part);
  const unitOf=()=>row.angles?'°':words('cm');
  const label=()=>name()+' · '+keyName(field.key)+' '+unitOf();
  slider(plot,words('curve.seek'));
  plot.dataset.curve='seek';
  // Pausing a preview can synchronously select another key or clear the graph.
  function pauseHere() {
    if (!row || locked || gesture.active) return false;
    const target=row;
    pause();
    return row===target && !locked;
  }
  const keys={ArrowUp:1,ArrowRight:1,ArrowDown:-1,ArrowLeft:-1,PageUp:10,PageDown:-10};
  function adjust(node,change) {
    node.addEventListener('keydown',e=>{
      if (e.altKey || e.ctrlKey || e.metaKey || !Object.hasOwn(keys,e.key) && e.key!=='Home' && e.key!=='End') return;
      e.preventDefault(); e.stopPropagation();
      if (!node.hidden && pauseHere()) change(e,keys[e.key]);
    });
  }
  adjust(plot,(e,step)=>seek(clamp(step?current+step*(e.shiftKey?10:1):e.key==='Home'?0:last,0,last)));
  function pointed(e) {
    const rect=canvas.getBoundingClientRect();
    return clamp(Math.round(drawing.start+clamp((e.clientX-rect.left)/Math.max(1,rect.width),0,1)*(drawing.end-drawing.start)),0,last);
  }
  plot.addEventListener('pointerdown',e=>{
    if (e.button || scrubId!==null || !pauseHere()) return;
    try {
      plot.setPointerCapture?.(e.pointerId);
      if (plot.hasPointerCapture?.(e.pointerId)) scrubId=e.pointerId;
    } catch { /* a click alone still seeks */ }
    seek(pointed(e));
  });
  for (const type of ['pointerup','pointercancel','lostpointercapture']) {
    plot.addEventListener(type,e=>{ if (e.pointerId===scrubId) scrubId=null; });
  }
  plot.addEventListener('pointermove',e=>{
    if (!row || locked || gesture.active) return;
    if (scrubId===e.pointerId && plot.hasPointerCapture?.(e.pointerId)) seek(pointed(e));
    else if (!e.buttons) sample(pointed(e));
  });
  plot.addEventListener('pointerleave',()=>at(current));
  function grip(kind,direction) {
    const node=el('span','md-curve-grip');
    node.dataset.curve=kind;
    slider(node,words(direction?direction<0?'reachIn':'reachOut':'curve.amount'));
    if (!direction) node.setAttribute('aria-orientation','vertical');
    canvas.append(node);
    const spec=()=>direction?{key:'reach',min:1,max:longestReach,value:row.reach}:field;
    gesture.bind(node,e=>{
      if (node.hidden || !pauseHere()) return false;
      const {width,height}=canvas.getBoundingClientRect();
      held={...spec(),row,drawing,width:Math.max(1,width),height:Math.max(1,height),x:e.clientX,y:e.clientY};
      return true;
    },e=>{
      const {x,y,width,height,value,min,max,key,drawing:g}=held;
      const delta=direction?(e.clientX-x)*(g.end-g.start)/width*direction:(y-e.clientY)*g.high*2.5/height;
      const next=clamp((direction?Math.round:round)(value+delta*(e.shiftKey?.1:1)),min,max);
      if (next===(held.next ?? value)) return;
      held.next=next;
      edit(held.row,key,next,false);
    },()=>{
      const done=held; held=null;
      if (done.next!==undefined) edit(done.row,done.key,done.next,true);
    });
    adjust(node,(e,step)=>{
      const {value,min,max,key}=spec(), gain=direction?direction:e.shiftKey?.1:1;
      const home=direction<0?max:min, end=direction<0?min:max;
      const next=clamp(step?round(value+step*gain):e.key==='Home'?home:end,min,max);
      if (value!==next) edit(row,key,next,'soon');
    });
    return node;
  }
  const incoming=grip('in',-1), outgoing=grip('out',1), amplitude=grip('value',0);
  let selected='', coordinates='';
  const tangents=[];
  const percent=n=>round(n*100);
  const editable=()=>canBezier && row?.bezier && drawing?.free && !locked;
  function selectHandle(id) {
    const chosen=tangents.find(t=>t.id===id && !t.node.hidden);
    if (!chosen || !row?.bezier) return;
    selected=handle.value=id;
    const {side,i}=chosen, values=row.bezier[side];
    const stamp=[row.id,id,...values].join('/');
    if (coordinates!==stamp) {
      phase.value=String(percent(values[i]));
      weight.value=String(percent(values[i+1]));
      coordinates=stamp;
    }
    for (const t of tangents) {
      t.node.dataset.selected=String(t===chosen);
      t.guide.setAttribute('data-selected',String(t===chosen));
    }
  }
  function update(t,next,done) {
    if (sameHandle(t,next,row.bezier)) return;
    if (held) held.next=next;
    edit(row,'bezier',next,done);
  }
  for (const side of ['in','out']) for (const i of [0,2]) {
    const id=side+(i?2:1), node=el('span','md-curve-handle'), guide=svg('line');
    const option=el('option','',words('curve.'+id)), name=words('curve.'+id);
    const t={side,i,id,node,guide,option};
    tangents.push(t);
    node.dataset.curve=id;
    slider(node,name);
    node.setAttribute('aria-keyshortcuts','ArrowLeft ArrowRight ArrowUp ArrowDown');
    guide.setAttribute('vector-effect','non-scaling-stroke');
    option.value=id;
    handle.append(option); picture.append(guide); canvas.append(node);
    node.addEventListener('focus',()=>selectHandle(id));
    gesture.bind(node,e=>{
      if (!editable() || node.hidden || !pauseHere()) return false;
      selectHandle(id);
      const {width,height}=canvas.getBoundingClientRect();
      held={row,drawing,original:row.bezier,x:e.clientX,y:e.clientY,
        dx:(drawing.end-drawing.start)/Math.max(1,width)/row.reach,dy:100/Math.max(1,height)/(drawing.y(1)-drawing.y(0))};
      return true;
    },e=>{
      if (!editable() || row!==held.row) return;
      held.lastX=e.clientX; held.lastY=e.clientY;
      update(t,dragHandle(t,held,e),false);
    },(release,restore)=>{
      const done=held; held=null;
      if (!done.next || row!==done.row || !editable()) return;
      // The last position may arrive only on pointerup. Releasing Shift without moving
      // must not turn a fine adjustment into a full one.
      const moved=release && (release.clientX!==done.lastX || release.clientY!==done.lastY);
      const next=moved?dragHandle(t,done,release):done.next;
      // Previewing a hand or foot on its own may have detached it from its guide.
      if (restore && sameHandle(t,next,done.original)) return restore();
      edit(done.row,'bezier',next,true);
    });
    adjust(node,(e,step)=>{
      if (!editable() || node.hidden) return;
      selectHandle(id);
      const values=row.bezier[side], delta=(step || 0)*(e.shiftKey?.001:.01);
      const horizontal=e.key==='ArrowLeft' || e.key==='ArrowRight';
      update(t,movedHandle(t,row.bezier,values[i]+(horizontal?delta:0),!step?Number(e.key==='End'):values[i+1]+(horizontal?0:delta)),'soon');
    });
  }
  picture.append(line);
  for (const input of [mode,handle,phase,weight,channel,amount,reach]) input.addEventListener('focus',pauseHere);
  mode.addEventListener('change',()=>{
    const free=mode.value==='free';
    if (mode.hidden || !canBezier && free || !pauseHere() || !!row.bezier===free) return;
    edit(row,'bezier',free?defaultBezier():null,true);
  });
  reset.addEventListener('click',()=>{
    if (editable() && pauseHere()) edit(row,'bezier',defaultBezier(),true);
  });
  handle.addEventListener('change',()=>{ if (editable() && !gesture.active) selectHandle(handle.value); });
  for (const input of [phase,weight]) {
    const commit=()=>{
      if (!editable() || !input.reportValidity() || !pauseHere()) return;
      const t=tangents.find(t=>t.id===selected), value=input.valueAsNumber/100;
      if (!t || !Number.isFinite(value)) return;
      const v=row.bezier[t.side];
      update(t,movedHandle(t,row.bezier,input===phase?value:v[t.i],input===weight?value:v[t.i+1]),true);
      coordinates=''; selectHandle(selected);
    };
    input.addEventListener('change',commit);
    input.addEventListener('keydown',e=>{
      if (e.key==='Enter' && !e.isComposing) { e.preventDefault(); commit(); }
    });
  }
  function drawHandles(g) {
    mode.hidden=(!g.left && !g.right || !canBezier) && !row.bezier;
    mode.value=row.bezier?'free':'auto';
    mode.disabled=locked;
    controls.hidden=!g.free || !canBezier;
    for (const n of [handle,phase,weight,reset]) n.disabled=!editable();
    canvas.dataset.free=String(g.free);
    anchor.hidden=!g.free;
    anchor.style.left=g.x(row.frame)+'%';
    canvas.style.setProperty?.('--md-before',Math.max(0,g.x(0))+'%');
    canvas.style.setProperty?.('--md-after',Math.max(0,100-g.x(last))+'%');
    for (const {id,node,guide,side,i,option} of tangents) {
      const point=g.points[id];
      node.hidden=option.hidden=!g.free || !point || !canBezier;
      guide.setAttribute('visibility',node.hidden?'hidden':'visible');
      if (node.hidden) continue;
      const {anchor,x,y}=point;
      guide.setAttribute('x1',anchor[0]); guide.setAttribute('y1',anchor[1]);
      guide.setAttribute('x2',x); guide.setAttribute('y2',y);
      node.style.left=x+'%'; node.style.top=y+'%';
      const v=row.bezier[side];
      limits(node,0,100,percent(v[i+1]));
      node.setAttribute('aria-disabled',String(locked));
      describeHandle(node,words,id,x,y,percent(v[i]),percent(v[i+1]));
    }
    if (!controls.hidden) selectHandle(g.points[selected]?selected:g.left?'in2':'out1');
    else coordinates='';
  }
  for (const input of [amount,reach]) {
    const commit=()=>{
      if (input.disabled || !input.reportValidity() || !pauseHere()) return;
      const value=input.valueAsNumber, radius=input===reach;
      if (Number.isFinite(value) && value!==(radius?row.reach:field.value)) edit(row,radius?'reach':field.key,value,true);
    };
    input.addEventListener('change',commit);
    input.addEventListener('keydown',e=>{
      if (e.key==='Enter' && !e.isComposing) { e.preventDefault(); commit(); }
    });
  }
  root.addEventListener('keydown',e=>{
    if (e.target.matches?.('input,select') || e.target===summary && e.key===' ') e.stopPropagation();
  });
  channel.addEventListener('change',()=>{ if (!locked && row && !gesture.active) { selection=channel.value; draw(); } });
  zoom.addEventListener('click',()=>{ if (!locked && row && !gesture.active) { wide=!wide; draw(); } });
  root.addEventListener('toggle',()=>{
    if (!root.open) resetSize();
    readout.hidden=!row || !root.open;
    if (root.open && row) draw();
  });
  function at(frame) {
    current=frame;
    sample(frame);
  }
  function sample(frame) {
    if (!root.open || !row || !drawing) return;
    const weight=curveWeight(row,frame), x=drawing.x(frame);
    readout.textContent=words('at',{frame})+' · '+words('curve.weight',{n:round(weight*100)});
    if (frame===current) {
      plot.setAttribute('aria-valuenow',String(current));
      plot.setAttribute('aria-valuetext',readout.textContent);
    }
    cursor.hidden=x<0 || x>100;
    cursor.style.left=x+'%';
    cursor.style.setProperty?.('--md-sample',drawing.y(weight)+'%');
  }
  function draw() {
    const choices=curveChannels(row);
    field=choices.find(c=>c.key===selection) || choices.reduce((a,b)=>Math.abs(a.value)>=Math.abs(b.value)?a:b);
    selection=field.key;
    const stamp=choices.map(c=>c.key).join();
    if (signature!==stamp) {
      channel.replaceChildren(...choices.map(({key})=>{ const option=el('option','',keyName(key)); option.value=key; return option; }));
      signature=stamp;
    }
    channel.value=field.key; unit.textContent=unitOf();
    amount.setAttribute('aria-label',label());
    amount.min=field.min; amount.max=field.max;
    // A delayed check can repaint the very same edit while a number is being typed.
    const next=[row.id,row.frame,field.key,field.value,row.reach].join('/');
    if (shown!==next) { amount.value=String(field.value); reach.value=String(row.reach); shown=next; }
    const g=drawing=graph(row,last,field.value,held?.drawing,wide);
    scale(g,last);
    const fixed=!g.left && !g.right;
    drawHandles(g);
    fade.hidden=fixed; zoom.hidden=fixed;
    zoom.textContent=words(wide?'curve.focus':'curve.full');
    for (const node of [channel,amount,reach,zoom]) node.disabled=locked;
    canvas.dataset.channel=field.key;
    line.setAttribute('d',g.path);
    fill.setAttribute('d',g.path+' V'+g.base+' H0 Z');
    for (const [node,side] of [[incoming,-1],[outgoing,1]]) {
      node.hidden=g.free || (side<0?!g.left:!g.right);
      node.style.left=clamp(g.x(row.frame+side*row.reach),0,100)+'%';
      node.style.top=field.value<0?'14%':'86%';
      limits(node,1,longestReach,row.reach);
      node.setAttribute('aria-valuetext',words('at',{frame:clamp(row.frame+side*row.reach,0,last)})+' · '+words('curve.fade')+' '+row.reach);
    }
    amplitude.hidden=g.free;
    amplitude.style.left=g.x(row.frame)+'%'; amplitude.style.top=g.y(1)+'%';
    amplitude.setAttribute('aria-label',label());
    limits(amplitude,field.min,field.max,field.value);
    limits(plot,0,last,current);
    for (const node of [incoming,outgoing,amplitude,plot]) node.setAttribute('aria-disabled',String(locked));
    leftLabel.textContent=String(Math.max(0,g.start)); rightLabel.textContent=String(Math.min(last,g.end));
    hint.hidden=!controls.hidden;
    hint.textContent=words(!canBezier?'curve.legacy':fixed?'curve.flat':'curve.hint');
    at(current);
  }
  function paint(drag,frame,blocked) {
    if (row?.id!==drag?.id || row?.part!==drag?.part) selection='';
    if (!gesture.active) held=null;
    row=drag; current=frame; locked=blocked;
    if (!row) resetSize();
    title.textContent=words('curve.title')+(row?' · '+name()+' · '+words('at',{frame:row.frame}):'');
    empty.hidden=!!row; body.hidden=!row; readout.hidden=!row || !root.open;
    if (root.open && row) draw();
  }
  return {root,paint,at};
}
