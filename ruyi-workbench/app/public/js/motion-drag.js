// Dragging a motion on its page: handles on the figure, how far a drag reaches on the track, the old motion as a shadow, the list of
// drags, and [Keep]. The engine computes along (13cb); this page shows its answers and smooths between them. One person only.
import { el } from './util.js';
import { t, getLocale } from './i18n.js';
import { motionDragBrief } from './motion-drag-brief.js';
import { editKey, setCurveValue } from './motion-drag-model.js';
import { createTimeline } from './motion-drag-timeline.js';
import { createDragCurves } from './motion-drag-curves.js';
import { api, apiErrorInfo } from './net.js';
import { text, button, feedback, progress, projectCopyButton } from './hyperlink-controls.js';
import { mountStage, bodyFor } from './motion-stage.js';
import { follow, markAbove } from './page-marks.js';
import { openTake } from './motion-stage-scene.js';
import { jointAt, limits } from './motion-stage-data.js';
import { headingOf, rolesOf } from './motion-stage-body.js';
import { project, clamp, sub, normal, madd, cross, reject } from './motion-stage-math.js';
import { parts, scopes, angleLimits, handles, dragScene, apply, pull, told, createList, editHistory, verdict, carried, through, savedDrags, saveDrags, longestReach, defaultBezier } from './motion-drag-model.js';
import { createGizmo, dragPosition, dragAngles } from './motion-drag-gizmo.js';

const words=(key,values)=>t('hl.drag.'+key,values);
const partName=part=>words('part.'+part);
const freshKey=()=>Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('');
const usualReach=15;

// The conversation with the workbench. A helper that ended because nobody asked is opened again, and the question repeated once: `waking` says so.
function createEngine(item,sessionId,signal,waking) {
  let visit='', opening=null;
  const post=(body,options)=>api('/api/hyperlink/drag',{method:'POST',cache:'no-store',signal,...options,body:JSON.stringify({sessionId,...body})});
  // Leaving does not interrupt this one: a helper whose number never arrived could not be closed.
  const open=()=>opening ??= post({action:'open',ref:item.ref,sha256:item.sha256},{signal:undefined}).then(reply=>{ visit=reply.drag; return reply; },error=>{ opening=null; throw error; });
  async function ask(action,more,options) {
    if (action==='kept') return post({action,ref:item.ref,sha256:item.sha256,...more},options);
    for (let again=false;;again=true) {
      await open();
      try { return await post({action,drag:visit,...more},options); }
      catch (error) { if (again || apiErrorInfo(error).code!=='rlink.drag_gone') throw error; opening=null; waking(); }
    }
  }
  return {open,ask,close:()=>{ opening?.then(()=>post({action:'close',drag:visit},{signal:undefined,keepalive:true})).catch(()=>{}); }};
}

// Questions while the pointer moves: one at a time, and always the newest. So the pace is the one the engine can keep.
export function createPump(ask,arrive,fail) {
  let busy=null, again=false, generation=0;
  async function run() {
    try {
      do {
        again=false;
        const mine=generation;
        try {
          const reply=await ask();
          if (reply && mine===generation) arrive(reply);
        } catch (error) { if (mine===generation) throw error; }
      } while (again);
    }
    catch (error) { again=false; fail(error); }
    finally { busy=null; }
  }
  return {cancel() { generation++; again=false; }, next() { if (busy) again=true; else busy=run(); return busy; }, idle:()=>busy || Promise.resolve()};
}

// Direct drags own a pointer. Keyboard transforms stay active until confirmed or cancelled.
export function createGesture(signal,snapshot,heldClass='md-held') {
  let owner=null;
  function finish(commit,release) {
    if (!owner) return;
    const {node,id,done,restore}=owner;
    owner=null;
    node.classList.remove(heldClass);
    if (id!==null) try { node.releasePointerCapture(id); } catch { /* capture already lost */ }
    if (commit) done(release,restore); else restore();
  }
  const cancel=()=>finish(false), options={capture:true,signal};
  window.addEventListener('blur',cancel,{signal});
  window.addEventListener('pagehide',cancel,{signal});
  document.addEventListener('visibilitychange',()=>{ if (document.hidden) cancel(); },{signal});
  window.addEventListener('keydown',e=>{
    if (!owner || e.isComposing || e.keyCode===229) return;
    if (e.key==='Escape' || owner.id===null && e.key==='Enter') {
      e.preventDefault(); e.stopImmediatePropagation(); finish(e.key==='Enter');
    }
  },options);
  window.addEventListener('pointermove',e=>{ if (owner?.id===null) owner.move(e); },options);
  window.addEventListener('contextmenu',e=>{ if (owner?.id===null) { e.preventDefault(); cancel(); } },options);
  let swallowClick=false;
  window.addEventListener('click',e=>{
    if (swallowClick) { swallowClick=false; e.preventDefault(); e.stopImmediatePropagation(); }
  },options);
  window.addEventListener('pointerdown',e=>{
    swallowClick=false;
    if (owner?.id===null) {
      e.preventDefault(); e.stopImmediatePropagation();
      swallowClick=e.button===0;
      finish(e.button===0 && owner.view.contains(e.target));
      return;
    }
    if (owner && owner.id!==e.pointerId) { e.preventDefault(); e.stopImmediatePropagation(); cancel(); }
  },options);
  signal.addEventListener('abort',cancel,{once:true});
  return {cancel,get active() { return !!owner; },
    modal(node,view,start,move,done) {
      if (owner) return false;
      const restore=snapshot();
      if (!start()) return false;
      owner={id:null,node,view,move,done,restore};
      node.classList.add(heldClass);
      return true;
    },
    bind(node,start,move,done) {
      const matches=e=>owner?.node===node && owner.id===e.pointerId;
      node.addEventListener('pointerdown',e=>{
        if (owner || e.button || e.isPrimary===false) return;
        e.preventDefault(); e.stopPropagation();
        node.focus({preventScroll:true});
        const restore=snapshot();
        if (!start(e)) return;
        owner={node,id:e.pointerId,done,restore};
        node.classList.add(heldClass);
        try { node.setPointerCapture(e.pointerId); } catch { cancel(); }
      });
      node.addEventListener('pointermove',e=>{ if (matches(e)) move(e); });
      for (const type of ['pointerup','pointercancel','lostpointercapture'])
        node.addEventListener(type,e=>{ if (matches(e)) finish(type==='pointerup',e); });
    }};
}

const endOf=part=>part.endsWith('-elbow')?part.replace('elbow','hand'):part.endsWith('-knee')?part.replace('knee','foot'):null;

// One pointer owner across both panes. Each pane uses its own projection in CSS pixels.
function createHandles(view,gesture,actions,signal) {
  let held=null, locked=false;
  let cursor=null, mainTool, sideTool;
  view.addEventListener('pointermove',e=>{ cursor={x:e.clientX,y:e.clientY}; },{signal});
  view.addEventListener('pointerleave',()=>{ cursor=null; },{signal});
  function pane(side) {
    const layer=el('div','md-handles'), buttons=new Map();
    layer.dataset.pane=side?'side':'main';
    layer.hidden=side;
    layer.append(el('span','md-view-label',words(side?'side':'front')));
    view.append(layer);
    let matrix=null;
    const options=part=>({part,matrix,width:Math.max(1,layer.clientWidth),height:Math.max(1,layer.clientHeight),...actions.pose(part)});
    const bind=(node,mode,part)=>gesture.bind(node,e=>{
      const which=part || actions.active();
      if (!matrix || locked || !which || !actions.begin(which,mode)) return false;
      held={part:which,mode,x:e.clientX,y:e.clientY,options,layer};
      actions.select(which);
      return true;
    },e=>{
      if (!held) return;
      const {left,top}=layer.getBoundingClientRect();
      update(e.clientX-held.x,e.clientY-held.y,0,e.shiftKey,held.x-left,held.y-top);
      held.x=e.clientX; held.y=e.clientY;
    },()=>{ layer.dataset.axis=''; held=null; actions.end(); });
    const gizmo=createGizmo(layer,bind,document);
    const tool=(part,key)=>{
      const b=buttons.get(part);
      if (locked || !matrix || !b || gesture.active) return;
      const swivel=key==='r' && endOf(part);
      const mode=swivel?'swivelDegrees':'';
      gesture.modal(b,view,()=>{
        if (!actions.begin(part,mode)) return false;
        held={part,mode,options,layer,key,...cursor};
        layer.dataset.axis=key.toUpperCase();
        actions.select(part);
        return true;
      },e=>{
        const {x,y}=held;
        // Starting with a toolbar button must not count the trip across the inspector as a move.
        if (x===undefined && !view.contains(e.target)) return;
        held.x=e.clientX; held.y=e.clientY;
        if (x===undefined) return;
        const dx=e.clientX-x,dy=e.clientY-y;
        if (swivel) actions.rotate({...options(part),dx,dy,fine:e.shiftKey});
        else if (key==='r' && held.axis) {
          const axis=held.axis, field=rotationField(part,axis);
          if (field) actions.adjust(field,(dx-dy)*(e.shiftKey?.125:.5));
        } else update(dx,dy,0,e.shiftKey);
      },()=>{ layer.dataset.axis=''; held=null; actions.end(); });
    };
    if (side) sideTool=tool; else mainTool=tool;
    for (const part of actions.available) {
      const b=el('button','md-handle'), name=el('span','md-name',partName(part));
      b.type='button'; b.hidden=true; b.dataset.part=part;
      b.title=words('handle',{part:partName(part)});
      b.setAttribute('aria-label',b.title);
      b.append(name);
      bind(b,'',part);
      b.addEventListener('keydown',e=>{
        const step={ArrowUp:[0,-4],ArrowDown:[0,4],ArrowLeft:[-4,0],ArrowRight:[4,0]}[e.key];
        if (!step || !matrix || e.altKey || e.ctrlKey || e.metaKey) return;
        e.preventDefault(); e.stopPropagation();
        if (gesture.active || locked || !actions.begin(part,'')) return;
        actions.select(part);
        const opts=options(part), [dx,dy]=step;
        if (angleLimits[part] && !endOf(part)) actions.rotate({...opts,dx,dy,fine:e.shiftKey});
        else actions.move(from=>{
          const to=part==='body'?dragPosition({...opts,point:from,dx,dy}):pull(matrix,from,dx,dy,opts.width,opts.height,e.shiftKey && !!dy);
          return madd(from,normal(sub(to,from)),.01);
        });
        actions.end(true,true);
      });
      layer.append(b); buttons.set(part,b);
    }
    return (next,dual,playing)=>{
      matrix=next;
      layer.hidden=!next || playing;
      for (const b of buttons.values()) b.disabled=locked;
      if (layer.hidden) return;
      layer.classList.toggle('md-half',dual);
      for (const [part,b] of buttons) {
        const opts=options(part), at=project(matrix,opts.point);
        b.classList.toggle('md-selected',actions.active()===part);
        b.hidden=!at || !b.classList.contains('md-held') && (at.x<0 || at.x>1 || at.y<0 || at.y>1);
        if (!b.hidden) b.style.transform='translate('+(at.x*opts.width).toFixed(1)+'px,'+(at.y*opts.height).toFixed(1)+'px) translate(-50%,-50%)';
      }
      const selected=actions.active();
      gizmo(!locked && selected && buttons.has(selected)?options(selected):null);
    };
  }
  function update(dx,dy,steps,fine,x,y) {
    const {part,options,mode,axis}=held, opts={...options(part),mode:axis || mode,dx,dy,steps,x,y,fine};
    if (mode?.endsWith('Degrees') || angleLimits[part] && !endOf(part)) {
      if (!steps) actions.rotate(opts);
    } else if (fine && !held.key && !steps && !opts.mode && part!=='body') {
      // Preserve the original Shift + vertical depth gesture. Shift + wheel is the fine depth adjustment.
      actions.move(from=>pull(opts.matrix,from,0,dy,opts.width,opts.height,true));
    } else actions.move(from=>dragPosition({...opts,point:from}));
    refresh();
  }
  const primary=pane(false), secondary=pane(true);
  let last=[];
  const refresh=()=>{ const [one,two,playing]=last; primary(one,!!two,playing); secondary(two,!!two,playing); };
  view.addEventListener('wheel',e=>{
    if (!held || !gesture.active || !e.deltaY) return;
    e.preventDefault(); e.stopPropagation();
    update(0,0,Math.sign(e.deltaY),e.shiftKey);
  },{capture:true,passive:false,signal});
  window.addEventListener('keydown',e=>{
    if (!held || !gesture.active || e.altKey || e.ctrlKey || e.metaKey || !/^[xyz]$/i.test(e.key)) return;
    if (held.key!=='r' && angleLimits[held.part] && !endOf(held.part)) return;
    e.preventDefault(); e.stopPropagation();
    const axis=e.key.toLowerCase();
    if (held.mode?.endsWith('Degrees') || held.part==='body' && axis==='y' || held.key==='r' && !rotationField(held.part,axis)) return;
    if (!e.repeat) held.axis=held.axis===axis?'':axis;
    held.layer.dataset.axis=[held.key,held.axis].filter(Boolean).join(' · ').toUpperCase();
  },{capture:true,signal});
  return {
    tool(part,key) {
      const box=view.getBoundingClientRect();
      const side=last[1] && cursor && cursor.x>box.left+box.width/2;
      (side?sideTool:mainTool)(part,key);
    },
    clear() { if (held) held.layer.dataset.axis=''; held=null; refresh(); },
    lock(on) { locked=on; refresh(); },
    seenBy(...args) { last=args; refresh(); }
  };
}

function rotationField(part,axis) {
  const candidates={x:['pitchDegrees','leanDegrees'],y:['yawDegrees','twistDegrees','forwardDegrees'],z:['sideDegrees','raiseDegrees']};
  return candidates[axis]?.find(k=>angleLimits[part]?.[k]);
}

// Use the same values and limits for a typed edit and a drag. Keep the inputs mounted while
// feedback arrives so a user (or a keyboard-driven client) can finish entering all three numbers.
function createInspector({applyValues,tool,brief,alive,pause}) {
  const precision=el('div','md-precision'), modeBar=el('div','md-modes'), extras=el('div','md-extras');
  const controls=['g','r'].map(key=>{
    const b=button(words('mode.'+key),()=>tool(key));
    b.dataset.go=key; b.setAttribute('aria-keyshortcuts',key.toUpperCase()); modeBar.append(b);
    return b;
  });
  const output=el('div','md-extra-note'), keys=el('p','md-keys',words('keys'));
  output.setAttribute('role','status');
  const copy=projectCopyButton({kind:'brief'},output,alive,brief);
  copy.textContent=words('copy'); copy.title=words('copyHint'); copy.dataset.go='brief';
  const help=button(words('shortcuts'),()=>{
    keys.hidden=!keys.hidden; help.setAttribute('aria-expanded',String(!keys.hidden));
  });
  keys.hidden=true;
  help.setAttribute('aria-expanded','false'); help.dataset.go='shortcuts';
  extras.append(copy,help,output,keys);
  let fields=[], stamp='', blocked=false;
  function submit() {
    if (blocked || !fields.length) return;
    const values={};
    for (const {input,key} of fields) {
      if (!input.reportValidity()) return;
      values[key]=input.valueAsNumber;
    }
    applyValues(values);
  }
  const applyButton=button(words('apply'),submit);
  applyButton.dataset.go='apply';
  precision.addEventListener('focusin',pause);
  precision.addEventListener('keydown',e=>{
    if (e.key==='Enter' && e.target.type==='number' && !e.isComposing) {
      e.preventDefault(); e.stopPropagation(); submit();
    }
  });
  return {precision,modeBar,extras,paint(part,frame,row,locked,busy){
    const turn=angleLimits[part] && !endOf(part);
    blocked=locked || busy;
    controls[0].disabled=blocked || !!turn;
    controls[1].disabled=blocked || !angleLimits[part];
    copy.disabled=blocked;
    applyButton.disabled=blocked;
    const axes=turn?Object.keys(angleLimits[part]):part==='body'?['x','z']:['x','y','z'];
    const next=JSON.stringify([part,frame,row?.position,row?.angles,row?.scope,row?.reach]);
    if (fields[0]?.part!==part) {
      fields=axes.map(key=>{
        const label=el('label','md-field'), input=el('input');
        const caption=turn?words('angle.'+key)+' °':key.toUpperCase()+' '+words('cm');
        input.type='number'; input.required=true; input.step='any'; input.dataset.field=key;
        if (turn) [input.min,input.max]=angleLimits[part][key];
        else { input.min=-99900; input.max=99900; }
        input.setAttribute('aria-label',partName(part)+' · '+caption);
        label.append(el('span','',caption),input);
        return {part,key,input,label};
      });
      precision.replaceChildren(...fields.map(({label})=>label),applyButton);
    }
    for (const {key,input} of fields) {
      input.disabled=blocked;
      if (stamp===next) continue;
      const i='xyz'.indexOf(key);
      const v=turn?row?.angles?.[key] || 0:row?(row.position[i]-row.from[i])*100:0;
      input.value=String(Math.round(v*1000)/1000);
    }
    if (stamp!==next || locked) output.replaceChildren();
    stamp=next;
  }};
}

function createKeyActions(last,run,choose) {
  const root=el('div','md-key-edit'), label=el('label','md-key-label',words('key.to')), dest=el('input');
  let row,stamp;
  const anchor=button('',()=>{ if (row && !anchor.disabled) choose(row); });
  anchor.dataset.go='key-return';
  dest.dataset.go='destination'; dest.type='number'; dest.min=0; dest.max=last; dest.step=1; dest.required=true;
  dest.setAttribute('aria-label',words('key.destination'));
  label.append(dest); root.append(anchor,label);
  function submit(action) {
    if (!row || dest.disabled || action!=='remove' && !dest.reportValidity()) return;
    run(row,action,dest.valueAsNumber);
  }
  const buttons=['move','duplicate','remove'].map(action=>{
    const b=button(words('key.'+action),()=>submit(action));
    b.dataset.go='key-'+action;
    b.title=words('key.'+action+'Hint');
    root.append(b);
    return b;
  });
  dest.addEventListener('keydown',e=>{
    if (e.key==='Enter' && !e.isComposing) {
      e.preventDefault(); e.stopPropagation(); submit(e.shiftKey?'duplicate':'move');
    }
  });
  return {root,paint(drag,locked,frame) {
    root.hidden=!drag;
    row=drag;
    const next=drag?.id+'@'+drag?.frame;
    if (stamp!==next) {
      stamp=next;
      dest.value=String(drag?.frame ?? 0);
      if (drag) {
        anchor.dataset.frame=String(drag.frame);
        anchor.dataset.keyPart=drag.part;
        anchor.textContent='◆ '+drag.frame;
        anchor.title=words('curve.return',{part:partName(drag.part),frame:drag.frame});
        anchor.setAttribute('aria-label',anchor.title);
      }
    }
    anchor.disabled=locked;
    anchor.dataset.away=String(drag?.frame!==frame);
    dest.disabled=locked;
    for (const b of buttons) b.disabled=locked;
  }};
}

// The part of the track that a drag reaches, with a grip at each end. Both ends move together: it fades out evenly before and after.
function createReach(track,last,gesture,widen,pause) {
  const band=el('div','md-reach'), grips=[-1,1].map(side=>{ const g=el('span','md-grip'); g.dataset.end=side<0?'in':'out'; return g; });
  const ns='http://www.w3.org/2000/svg', svg=document.createElementNS(ns,'svg'), curve=document.createElementNS(ns,'path');
  svg.setAttribute('viewBox','0 0 100 100');
  svg.setAttribute('preserveAspectRatio','none');
  svg.setAttribute('aria-hidden','true');
  curve.setAttribute('d','M0 100C25 100 25 0 50 0S75 100 100 100Z');
  svg.append(curve);
  band.append(svg,...grips);
  band.hidden=true;
  track.append(band);
  let shown=null, locked=false;
  for (const grip of grips) {
    grip.tabIndex=0;
    grip.setAttribute('role','slider');
    grip.setAttribute('aria-label',words(grip.dataset.end==='in'?'reachIn':'reachOut'));
    grip.title=words('reach');
    let x,reach;
    gesture.bind(grip,e=>{
      if (locked || grip.hidden || !shown) return false;
      const row=shown;
      pause();
      if (shown!==row || grip.hidden) return false;
      x=e.clientX; reach=shown.reach;
      return true;
    },e=>{
      e.stopPropagation();
      const delta=(e.clientX-x)*last/Math.max(1,track.getBoundingClientRect().width);
      widen(shown,reach+(grip.dataset.end==='out'?delta:-delta),false);
    },()=>widen(shown,shown.reach,true));
    grip.addEventListener('keydown',e=>{
      if (!shown || locked || grip.hidden || e.altKey || e.ctrlKey || e.metaKey) return;
      const out=grip.dataset.end==='out';
      const step={ArrowUp:1,ArrowDown:-1,ArrowRight:1,ArrowLeft:-1,PageUp:10,PageDown:-10}[e.key];
      if (!step && e.key!=='Home' && e.key!=='End') return;
      e.preventDefault(); e.stopPropagation();
      const row=shown;
      pause();
      if (shown!==row || grip.hidden) return;
      const edge=out?last-shown.frame:shown.frame;
      const next=clamp(step?shown.reach+step*(out?1:-1):(e.key==='End')===out?edge:1,1,longestReach);
      if (!gesture.active && next!==shown.reach) widen(shown,next,'soon');
    });
  }
  return {lock(on) { locked=on; band.classList.toggle('md-still',on); },
    show(drag) {
      shown=drag;
      band.hidden=!drag || last<1;
      if (band.hidden) return;
      const {frame,reach,scope='local'}=drag, a=['whole','until'].includes(scope)?0:frame, b=['whole','onward'].includes(scope)?last:frame;
      const start=a===0?0:Math.max(0,a-reach), end=b===last?last:Math.min(last,b+reach);
      const left=(a===0 && scope!=='local' && scope!=='onward'?0:a-reach), right=(b===last && scope!=='local' && scope!=='until'?last:b+reach);
      band.style.left=start/last*100+'%';
      band.style.right=(last-end)/last*100+'%';
      band.dataset.scope=scope;
      band.style.setProperty?.('--md-frame',(frame-start)/Math.max(1,end-start)*100+'%');
      const width=Math.max(1,right-left), visible=Math.max(1,end-start);
      svg.style.width=width/visible*100+'%';
      svg.style.left=(left-start)/visible*100+'%';
      svg.setAttribute('viewBox','0 0 '+width+' 100');
      const rise=a-left, flat=b-left;
      const shape=drag.bezier || defaultBezier();
      const segment=([x1,y1,x2,y2],at,len)=>'C'+[at+len*x1,100*(1-y1),at+len*x2,100*(1-y2)].join(' ')+' ';
      curve.setAttribute('d','M0 100'+segment(shape.in,0,rise)+rise+' 0H'+flat+segment(shape.out,flat,width-flat)+width+' 100Z');
      for (const grip of grips) {
        const first=grip.dataset.end==='in', at=first?start:end;
        grip.hidden=scope==='whole' || (first?scope==='until':scope==='onward');
        grip.setAttribute('aria-valuemin',String(first?Math.max(0,frame-longestReach):Math.min(last,frame+1)));
        grip.setAttribute('aria-valuemax',String(first?Math.max(0,frame-1):Math.min(last,frame+longestReach)));
        grip.setAttribute('aria-valuenow',String(at));
        grip.setAttribute('aria-valuetext',words('range',{at,start,end,reach}));
      }
    }};
}

const describe=(drag,heading)=>{
  const ways=drag.angles?Object.entries(drag.angles).filter(([,v])=>v || drag.swivelSet).map(([k,v])=>words('angle.'+k)+' '+Math.round(v*10)/10+'°'):
    told(sub(drag.position,drag.from),heading).map(({way,cm})=>words('way.'+way,{cm}));
  return partName(drag.part)+words('colon')+(ways.length?ways.join(words('comma')):words('way.none'));
};
const jointText=({joint,...r})=>words('turn',{...r,joint:words('joint.'+joint)});
const issueText=r=>words('issue.'+r.key,{part:r.part?partName(r.part):'',thing:r.thing || words('thing'),frame:r.frame,cm:r.cm,joints:r.joints?.map(jointText).join(words('comma'))});

// Arrow keys move within a group without applying an edit. Enter and Space still use the native button action.
function panelNavigation(group,items,across=false) {
  group.addEventListener('keydown',e=>{
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const choices=items().filter(b=>!b.hidden && !b.disabled), index=choices.indexOf(e.target);
    if (index<0) return;
    const step=across?{ArrowLeft:-1,ArrowRight:1,ArrowUp:-2,ArrowDown:2}[e.key]:{ArrowUp:-1,ArrowDown:1}[e.key];
    if (!step && e.key!=='Home' && e.key!=='End') return;
    e.preventDefault(); e.stopPropagation();
    choices[step?clamp(index+step,0,choices.length-1):e.key==='Home'?0:choices.length-1].focus();
  });
}

// Keep the figure and the version actions in sight while the inspector scrolls through edits and checks.
function createPanel(actions) {
  const root=el('div','md-panel'), now=el('p','md-now'), numbers=el('div','md-numbers'), issues=el('ul','md-issues'), list=el('ol','md-list'), bar=el('div','hl-tools md-actions'), status=el('p','md-status');
  root.setAttribute('role','region');
  root.setAttribute('aria-label',words('editor'));
  now.setAttribute('aria-live','polite');
  now.setAttribute('aria-atomic','true');
  status.setAttribute('role','status');
  const undo=button(words('undo'),actions.undo), keep=button(words('keep'),actions.keep,'primary'), leave=button(words('leave'),actions.leave);
  const redo=button(words('redo'),actions.redo), split=button(words('split'),actions.split), play=button(words('preview'),actions.preview);
  for (const [key,b] of Object.entries({undo,redo,keep,leave,split,play})) b.dataset.go=key;
  const shortcut=(b,keys)=>{
    b.setAttribute('aria-keyshortcuts',keys);
    b.title=b.textContent+' · '+keys;
  };
  shortcut(undo,'Control+Z'); shortcut(redo,'Control+Shift+Z'); shortcut(split,'5');
  const tools=el('div','md-options'), select=el('select','md-pick'), range=el('div','md-scopes');
  const partRow=el('div','md-part'), partLabel=el('label','md-part-label',words('part'));
  partLabel.append(select);
  partRow.append(partLabel);
  if (actions.modeBar) partRow.append(actions.modeBar);
  select.setAttribute('aria-label',words('part'));
  select.addEventListener('change',()=>actions.select(select.value));
  for (const part of actions.available) {
    const choice=el('option','',partName(part)); choice.value=part; select.append(choice);
  }
  const scopeGroup=el('div','md-extent'), title=el('div','md-title',words('scopeLabel'));
  range.setAttribute('role','group');
  range.setAttribute('aria-label',words('scopeLabel'));
  scopeGroup.append(title,range);
  const buttons=scopes.map((scope,i)=>{
    const b=button(words('scope.'+scope),()=>actions.scope(scope));
    b.dataset.scope=scope;
    shortcut(b,'Alt+'+(i+1));
    const shape=el('span','md-shape');
    shape.setAttribute('aria-hidden','true');
    b.prepend(shape);
    range.append(b); return b;
  });
  panelNavigation(range,()=>buttons,true);
  panelNavigation(list,()=>Array.from(list.querySelectorAll('button')));
  const check=(name,on)=>{
    const label=el('label','md-check'), input=el('input');
    input.type='checkbox'; input.checked=on; input.dataset.go=name;
    label.append(input,words(name)); return {label,input};
  };
  const pin=check('pin',false), auto=check('auto',false);
  const playback=el('div','md-playback');
  playback.append(split,play,auto.label);
  tools.append(partRow,pin.label);
  if (actions.precision) tools.append(actions.precision);
  tools.append(scopeGroup,playback);
  const scroll=el('div','md-scroll'), footer=el('div','md-footer');
  const tracks=el('div','md-tracks'), checks=el('div','md-checks');
  list.setAttribute('aria-label',words('tracks'));
  tracks.append(el('div','md-title',words('tracks')),list);
  checks.tabIndex=-1;
  checks.setAttribute('role','group');
  checks.setAttribute('aria-label',words('diagnostics'));
  checks.append(el('div','md-title',words('diagnostics')),numbers,issues);
  bar.append(undo,redo,leave,keep);
  scroll.append(tools,now,tracks,checks);
  if (actions.extras) footer.append(actions.extras);
  footer.append(bar,status);
  root.append(scroll,footer);
  const line=(key,{before,after,worse,joint,frame})=>{
    const p=el('p','md-number'+(worse?' md-worse':''),words(key,{before,after}));
    if (joint) p.append(' ',words('where',{joint:words('joint.'+joint),frame}));
    return p;
  };
  return {root,status,pin:pin.input,auto:auto.input,
    view(dual) { split.setAttribute('aria-pressed',String(dual)); },
    paint({rows,chosen,heading,found,taken,span,active,scope,allowed,locked,playable}) {
      select.value=active;
      select.disabled=locked;
      pin.label.hidden=!endOf(active);
      pin.input.disabled=locked;
      play.disabled=locked || !playable || !found;
      scopeGroup.hidden=range.hidden=allowed.length<2;
      buttons.forEach((b,i)=>{
        b.hidden=!allowed.includes(scopes[i]); b.disabled=locked;
        b.setAttribute('aria-pressed',String(scope===scopes[i]));
      });
      if (chosen) {
        const [start,end]=span(chosen), detail=describe(chosen,heading(chosen)), frames=words('span',{frame:chosen.frame,start,end});
        if (now.textContent!==detail+' '+frames) now.replaceChildren(el('strong','md-detail',detail),' ',el('span','md-span',frames));
      } else if (now.textContent!==words('hint')) now.textContent=words('hint');
      numbers.replaceChildren(...(found?[line('slide',found.slide),line('beyond',found.beyond)]:[]));
      const notices=[...taken,...(found?found.issues:[])];
      issues.replaceChildren(...notices.map(r=>el('li','',issueText(r))));
      issues.hidden=!notices.length;
      checks.hidden=!found && issues.hidden;
      tracks.hidden=list.hidden=!rows.length || rows.length===1 && rows[0]===chosen;
      const inside=list.contains(document.activeElement);
      list.replaceChildren(...rows.map(drag=>{
        const row=el('li'), b=button(partName(drag.part),()=>actions.choose(drag));
        const [first,last]=span(drag), scale=100/Math.max(1,actions.last);
        b.title=describe(drag,heading(drag))+' · '+words('span',{frame:drag.frame,start:first,end:last});
        b.setAttribute('aria-label',b.title);
        b.setAttribute('aria-pressed',String(drag===chosen));
        const lane=el('span','md-lane'), fill=el('span','md-fill'), marker=el('span','md-marker');
        lane.setAttribute('aria-hidden','true');
        fill.dataset.scope=drag.scope || 'local';
        fill.style.left=first*scale+'%'; fill.style.width=(last-first)*scale+'%';
        marker.style.left=drag.frame*scale+'%';
        lane.append(fill,marker);
        b.append(lane,el('span','md-at',words('at',{frame:drag.frame})));
        row.append(b);
        return row;
      }));
      if (inside) (list.hidden?select:list.querySelector('[aria-pressed=true]') || select).focus({preventScroll:true});
    },
    // `may`: which of the two buttons can be used now. Leaving is always possible.
    say(key,may={}) {
      status.replaceChildren(key?words(key):'');
      status.dataset.state=key;
      if (key==='checkedBad') status.append(button(words('diagnostics'),()=>checks.focus(),'md-jump'));
      undo.disabled=!may.undo;
      redo.disabled=!actions.canRedo();
      keep.disabled=!may.keep;
    }};
}

// The pose that is on screen goes over to the next answer in a moment, so an engine at 10 answers a second still looks smooth.
function createGlide(person,redraw) {
  let raf=0, from=null, to=null, at=0, begun=0, long=0, before=0;
  const row=person.count*3, still=()=>matchMedia('(prefers-reduced-motion: reduce)').matches;
  function step(now) {
    raf=0;
    const k=clamp((now-begun)/long,0,1);
    for (let i=0;i<row;i++) person.world[at+i]=from[i]+(to[i]-from[i])*k;
    if (k<1) raf=requestAnimationFrame(step);
    redraw();
  }
  return {
    over(frame,change) {
      const now=performance.now(), since=now-before;
      before=now;
      if (raf && at!==frame*row) person.world.set(to,at);
      cancelAnimationFrame(raf);
      raf=0;
      at=frame*row;
      from=person.world.slice(at,at+row);
      change();
      to=person.world.slice(at,at+row);
      if (still() || since>400) { redraw(); return; }
      begun=now;
      long=clamp(since,16,120);
      person.world.set(from,at);
      raf=requestAnimationFrame(step);
    },
    stop() { if (raf) { cancelAnimationFrame(raf); raf=0; person.world.set(to,at); } }
  };
}

// The take as it was, pale, behind the one that is being changed.
function shadowOf(scene,redraw) {
  const [person]=scene.characters, take=openTake({...scene,objects:[],marks:[],characters:[{...person,world:person.world.slice()}]});
  for (const p of take.people) if (p.figure) bodyFor(p.figure).then(mesh=>{ p.mesh=mesh; redraw(); });
  return take;
}

// One gesture can move a paired target. Keep its initial pose and the no-op rollback together.
function createPoseEdits({state,stage,timeline,gesture,person,frames,joints,point,available,allowed,list,history,reply,panel,
  pauseEditing,select,unlink,changed,paint,redraw,check}) {
  let origin, follow, previous, altered, swivel;
  function start(part,mode) {
    if (state.keeping || timeline.dragging) return false;
    pauseEditing();
    const at=stage.frame, end=endOf(part), linked=end && mode!=='swivelDegrees' && !panel.pin.checked && available.includes(end);
    const reach=state.chosen?.reach || usualReach, range=allowed(part).includes(state.extent)?state.extent:'local';
    const existing=p=>list.rows.find(d=>d.part===p && d.frame===at);
    const old=existing(part), oldEnd=linked && existing(end);
    const full=()=>{ panel.say('full',{undo:history.available,keep:!!state.found && reply.mayKeep}); return false; };
    state.holding=list.add(part,at,point(part),reach,range);
    if (!state.holding) return full();
    previous={row:old && structuredClone(old),end:oldEnd && structuredClone(oldEnd),chosen:state.chosen};
    swivel=null;
    if (mode==='swivelDegrees') {
      const pivot=jointAt(person,frames,at,person.parents[joints[part]]), axis=normal(sub(point(end),pivot));
      const start=point(part), radial=reject(sub(start,pivot),axis);
      const sign=(part.startsWith('left-')?1:-1)*(part.endsWith('knee')?-1:1);
      swivel={start,radial,tangent:cross(axis,radial),sign,angle:0};
    }
    origin=[...state.holding.position];
    follow=null; altered=false;
    if (linked) {
      const target=list.add(end,at,point(end),state.holding.reach,state.holding.scope);
      if (!target) {
        if (!old) list.rows.pop();
        state.holding=null;
        return full();
      }
      follow={target,base:[...target.position]};
    }
    return true;
  }
  function move(change) {
    const position=change(state.holding.position).map((v,k)=>clamp(v,k===1 && state.holding.part==='hips'?.15:-999,999));
    if (position.every((v,i)=>v===state.holding.position[i])) return;
    state.holding.position=position;
    delete state.holding.angles; delete state.holding.swivelSet; delete state.holding.followId;
    if (follow) {
      const {target,base}=follow;
      target.position=base.map((v,i)=>v+position[i]-origin[i]);
      target.scope=state.holding.scope; target.reach=state.holding.reach;
      if (state.holding.bezier) target.bezier=structuredClone(state.holding.bezier);
      else delete target.bezier;
      state.holding.followId=target.id;
    }
    altered=true;
    changed(false);
  }
  function setAngles(angles) {
    if (Object.keys(angles).every(k=>angles[k]===(state.holding.angles?.[k] || 0))) return;
    state.holding.angles=angles;
    altered=true;
    changed(false);
  }
  function adjust(field,by) {
    const angles=state.holding.angles;
    setAngles({...angles,[field]:clamp((angles[field] || 0)+by,...angleLimits[state.holding.part][field])});
  }
  function applyValues(values) {
    if (gesture.active || state.keeping || !start(state.active,'')) return;
    select(state.active);
    if (angleLimits[state.active] && !endOf(state.active)) setAngles(values);
    else move(()=>state.holding.from.map((v,i)=>v+(values['xyz'[i]] || 0)/100));
    lift(true);
  }
  function rotate(opts) {
    if (swivel) {
      // The helper accepts an absolute bend plane. Rotate the existing elbow/knee around its own
      // limb axis, so the first pixel does not reset an already bent limb to the neutral plane.
      const {start,radial,tangent,sign}=swivel;
      swivel.angle+=dragAngles({...opts,angles:{}}).swivelDegrees || 0;
      const a=sign*swivel.angle*Math.PI/180;
      move(()=>madd(madd(start,radial,Math.cos(a)-1),tangent,Math.sin(a)));
      return;
    }
    setAngles(dragAngles({...opts,angles:state.holding.angles}));
  }
  function lift(typed,arrow=false) {
    const done=state.holding;
    state.holding=null;
    const restore=(row,old)=>list.rows.splice(list.rows.indexOf(row),1,...(old?[old]:[]));
    const noop=!altered || !typed && !done.angles && !list.moved({...done,from:origin});
    if (noop) {
      if (follow) restore(follow.target,previous.end);
      restore(done,previous.row);
      state.chosen=previous.row || (altered?previous.chosen:null);
    } else {
      unlink(done);
      if (follow && !list.moved(follow.target)) { restore(follow.target); delete done.followId; }
      if (!list.moved(done)) {
        restore(done);
        // A pair of opposite arrow steps can return to another handle on this frame only.
        state.chosen=arrow?list.rows.findLast(d=>d.frame===done.frame) || null:null;
      }
    }
    follow=null;
    if (state.chosen) { state.active=state.chosen.part; state.extent=state.chosen.scope; }
    state.graphId=state.chosen?.id;
    if (!altered) {
      paint(); redraw();
      if (state.deferred) void check();
      return;
    }
    state.replay=!typed && !noop && state.chosen===done && panel.auto.checked;
    changed(typed?'soon':true);
  }
  return {begin:start,move,rotate,adjust,end:lift,applyValues};
}

// Move is coalesced while dragging. Check and Keep always use the full edit list.
function createDragFeedback({state,engine,stage,gesture,person,before,contacts,scene,glide,list,history,reply,panel,
  sessionId,item,life,alive,openClip,persist,showVersion,lock,paint,redraw,preview,occupied}) {
  const pump=createPump(()=>{ const drags=list.wire(); return drags.length?engine.ask('move',{drags}):null; },
    answer=>{ if (!alive()) return; if (state.asleep) { state.asleep=false; panel.say('',{undo:history.available}); } arrive(answer); },broke);
  const arrive=answer=>{
    if (!stage.playing) return glide.over(stage.frame,()=>apply(person,before,answer));
    glide.stop();
    apply(person,before,answer);
    redraw();
  };
  function changed(done,record=true) {
    if (done && (!record || history.commit())) state.key='';
    state.turn++;
    state.found=null;
    paint();
    panel.say(state.asleep?'opening':'',{undo:history.available});
    clearTimeout(state.typing);
    if (done===true) void check(); else if (done==='soon') { persist(state.key); void pump.next(); state.typing=setTimeout(()=>void check(),350); } else void pump.next();
  }
  // The whole motion once more, from the motion itself. Until it is through nothing can be kept.
  let checking;
  async function check() {
    if (!alive()) return;
    state.deferred=gesture.active;
    if (state.deferred) return;
    const mine=state.turn, drags=list.wire(), say=()=>{ if (!state.keeping) panel.say(state.asleep?'opening':drags.length?'checking':'',{undo:history.available}); };
    persist(state.key);
    say();
    // Undo to the original must be visible before the next gesture can take a snapshot.
    if (!drags.length) {
      pump.cancel(); glide.stop();
      person.contacts=contacts; person.world.set(before);
      stage.paintLane(); redraw();
      return;
    }
    try {
      if (checking) await checking.catch(()=>{});
      await pump.idle();
      if (mine!==state.turn || !alive()) return;
      say();
      const answer=await (checking=engine.ask('check',{drags}));
      if (mine!==state.turn || !alive()) return;
      state.asleep=false;
      arrive(answer);
      glide.stop();
      stage.paintLane();
      const spans=drags.map(list.span);
      if (typeof answer.mayKeep==='boolean') reply.mayKeep=answer.mayKeep;
      state.found=verdict(answer);
      state.found.issues.push(...through(scene,before,Math.min(...spans.map(s=>s[0])),Math.max(...spans.map(s=>s[1]))+1));
      redraw();
      paint();
      tell();
      if (state.replay && panel.auto.checked && state.chosen && stage.frame===state.chosen.frame && !stage.playing) preview();
      state.replay=false;
    } catch (error) { if (mine===state.turn) broke(error); }
  }
  // 'keep' makes the new version. 'kept' asks what became of it, when the person left meanwhile and has come back. It goes on without the page,
  // so the key stands beside the saved list before it begins, and the window is told when it ends (hyperlink-project.js).
  async function keep(action) {
    const drags=list.wire(), kept=detail=>window.dispatchEvent(new CustomEvent('motion:kept',{detail:{sessionId,away:!alive(),...detail}}));
    if (action==='keep' && (state.keeping || occupied() || !state.found) || !drags.length) return;
    const fresh=!state.key;
    state.key ||= freshKey();
    const stored=action==='keep'?persist(state.key):true;
    lock(true);
    panel.say('keeping');
    try {
      if (!await stored) { if (fresh) state.key=''; lock(false); broke({code:'rlink.drag_unkept'},true); return; }
      const made=await engine.ask(action,{drags,key:state.key},{signal:undefined});
      if (made.none) {
        if (!alive()) return;
        lock(false);
        panel.say('unsent',{undo:history.available,keep:!!state.found && reply.mayKeep});
        if (!state.found) panel.status.append(' ',button(text('retry'),()=>void check()));
        return;
      }
      if (made.state || !made.ref) { uncertain(made.state); return; }
      await persist('',true);
      kept({ref:made.ref});
      if (!alive()) return;
      panel.say('kept');
      showVersion(panel.status,made);
    } catch (error) {
      const code=apiErrorInfo(error).code;
      if (action==='keep' && /^rlink\.(?:stale|limited|disabled|drag_(?:look|list|failed))$/.test(code)) {
        if (fresh) { state.key=''; await persist(); }
        lock(false);
        if (alive()) broke(error);
        return;
      }
      if (!/^rlink\.drag_(?:unkept|half)$/.test(code)) { uncertain(); return; }
      kept({error});
      if (!alive()) return;
      lock(false);
      broke(error,true);
      if (action==='kept') panel.status.prepend(words('again',{n:list.rows.length}));
    }
  }
  function uncertain(state) {
    const message=state==='pending'?'pending':'unknown';
    if (!alive()) { window.dispatchEvent(new CustomEvent('motion:kept',{detail:{sessionId,away:true,message}})); return; }
    panel.say(message);
    panel.status.append(' ',button(words('ask'),()=>void keep('kept')));
  }
  function broke(error,mayAgain=false) {
    if (!alive()) return;
    state.asleep=false;
    panel.say('',{undo:history.available,keep:mayAgain && !!state.found});
    feedback(panel.status,error);
    if (apiErrorInfo(error).code==='rlink.stale') panel.status.append(button(text('openReference'),()=>{ life.abort(); openClip(item.ref); }));
    else if (!mayAgain) panel.status.append(button(text('retry'),()=>void check()));
  }
  // What the check came to. What is said about a new version stays.
  function tell() {
    if (!state.keeping) panel.say(!reply.mayKeep?'mayNot':state.found.issues.length || state.found.slide.worse || state.found.beyond.worse?'checkedBad':'checked',{undo:history.available,keep:reply.mayKeep});
  }
  return {pump,changed,check,keep,tell};
}

function bindDragShortcuts({host,state,timeline,gesture,stage,curves,actions,graphRow,operate,tool,setScope,split,undo,life}) {
  host.addEventListener('keydown',e=>{
    if (timeline.dragging || gesture.active && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault(); e.stopPropagation();
      return;
    }
    if (stage.playing || e.isComposing || e.ctrlKey || e.metaKey || e.altKey || e.target?.matches?.('input[type=number],textarea,select,[contenteditable=true]')) return;
    if (e.shiftKey && e.key.toLowerCase()==='d' && graphRow() && !state.keeping) {
      e.preventDefault(); e.stopPropagation(); stage.pause();
      curves.root.open=true;
      const dest=actions.root.querySelector('[data-go=destination]');
      dest.focus(); dest.select();
    } else if (e.key==='Delete' && !e.repeat && graphRow() && !state.keeping && (state.chosen===graphRow() || curves.root.contains(e.target))) {
      e.preventDefault(); e.stopPropagation(); operate(graphRow(),'remove');
    }
  },{capture:true,signal:life.signal});
  host.addEventListener('keydown',e=>{
    if (e.target?.matches?.('input[type=number],textarea,select,[contenteditable=true]') || e.isComposing) return;
    if (!gesture.active && !e.altKey && !e.ctrlKey && !e.metaKey && /^[gr]$/i.test(e.key)) {
      e.preventDefault(); e.stopPropagation(); tool(e.key.toLowerCase()); return;
    }
    if (e.altKey && !e.ctrlKey && !e.metaKey && /^[1-4]$/.test(e.key)) {
      e.preventDefault(); e.stopPropagation(); setScope(scopes[Number(e.key)-1]); return;
    }
    if (!e.altKey && !e.ctrlKey && !e.metaKey && e.key==='5') {
      e.preventDefault(); e.stopPropagation(); split(); return;
    }
    if (!(e.ctrlKey || e.metaKey) || e.altKey || e.key.toLowerCase()!=='z') return;
    e.preventDefault(); e.stopPropagation();
    undo(e.shiftKey);
  },{signal:life.signal});
}

// item: the take. scene: what the page shows of it. leave(frame): back to the ordinary picture. openClip(ref): opens the new version.
export function mountDrag(host,{item,label,scene:shown,frame,sessionId,signal,current,leave,openClip}) {
  const life=new AbortController(), alive=()=>!life.signal.aborted && host.isConnected && current();
  signal.addEventListener('abort',()=>life.abort(),{once:true});
  let woken=()=>{}, saving;
  const engine=createEngine(item,sessionId,life.signal,()=>woken());
  life.signal.addEventListener('abort',()=>saving?saving.finally(engine.close):engine.close(),{once:true});
  const back=at=>{ life.abort(); leave(at); };
  const waiting=el('div','hl-look-wait md-wait');
  host.replaceChildren(waiting);
  const scope=JSON.stringify([sessionId,item.ref,item.sha256]);
  let storage;
  try { storage=localStorage; } catch { storage=null; }
  function persistList(list,key='',clear=false) {
    const snapshot={...list,rows:clear?[]:structuredClone(list.rows)};
    const write=()=>saveDrags(scope,snapshot,key,storage);
    return navigator.locks?navigator.locks.request('ruyi.motionDrags',write).catch(()=>false):write();
  }
  function showVersion(status,made) {
    if (made.steps>1) status.append(' ',words('twoSteps'));
    if (made.ordinary) status.append(' ',words('ordinary'));
    status.append(' ',button(words('see'),()=>{ life.abort(); openClip(made.ref); },'primary'));
  }
  function openEditor() {
    if (!alive()) return;
    waiting.replaceChildren(progress(words('opening')),button(words('leave'),()=>back(frame)));
    engine.open().then(reply=>{ if (alive()) begin(reply); },error=>{
      if (!alive()) return;
      if (apiErrorInfo(error).code!=='rlink.drag_failed') return failed(error);
      const said=el('div'), retry=button(text('retry'),()=>{
        if (retry.disabled) return;
        retry.disabled=true;
        openEditor();
      },'primary');
      retry.dataset.go='retry-open';
      waiting.replaceChildren(said,retry,button(words('leave'),()=>back(frame)));
      feedback(said,error);
    }).catch(failed);
  }
  openEditor();

  function failed(error) {
    if (!alive()) return;
    const said=el('div');
    host.replaceChildren(waiting);
    waiting.replaceChildren(said,button(words('leave'),()=>back(frame)));
    // A saved version can outlive its source and the helper that opened it.
    const saved=apiErrorInfo(error).code==='rlink.stale' && savedDrags(scope,limits.frames,storage);
    if (!saved.key) { life.abort(); feedback(said,error); return; }
    const list=createList(limits.frames,saved.drags);
    async function inquire() {
      said.replaceChildren(words('keeping'));
      try {
        const made=await engine.ask('kept',{key:saved.key,drags:list.wire()});
        if (!alive()) return;
        if (made.ref) {
          await persistList(list,'',true);
          said.replaceChildren(words('kept'));
          showVersion(said,made);
          return;
        }
        if (made.none) { feedback(said,error); return; }
        said.replaceChildren(words(made.state==='pending'?'pending':'unknown'));
      } catch (why) { if (!alive()) return; feedback(said,why); }
      said.append(' ',button(words('ask'),inquire));
    }
    void inquire();
  }

  function begin(reply) {
    host.closest?.('.hl-backdrop')?.dispatchEvent(new Event('hl:edit'));
    const scene=dragScene(shown,reply), [person]=scene.characters, joints=handles(person), roles=rolesOf(person), before=person.world.slice(), contacts=person.contacts, {frames}=scene;
    const saved=savedDrags(scope,frames,storage), list=createList(frames,saved.drags), history=editHistory(list.rows), stageHost=el('div','md-stage');
    const persist=(key,clear)=>persistList(list,key,clear);
    // key: of the version that this list becomes. asleep: the engine is being opened again, and the page has said so.
    const latest=()=>list.rows.find(d=>d.followId && d.followId===list.rows.at(-1)?.id) || list.rows.at(-1) || null;
    const state={chosen:latest(),found:null,turn:0,key:saved.key,keeping:false,typing:0,holding:null,asleep:false,
      replay:false,graphId:undefined,deferred:false};
    let handle=null, stage=null;
    const heading=drag=>headingOf(roles,before.subarray(drag.frame*person.count*3,(drag.frame+1)*person.count*3));
    const caps=new Map((reply.parts ?? parts.slice(0,5).map(part=>({part,scopes:['local']}))).map(p=>[p.part,p]));
    const available=parts.filter(p=>caps.has(p) && Number.isInteger(joints[p]));
    const allowed=part=>scopes.filter(s=>caps.get(part)?.scopes?.includes(s));
    state.active=state.chosen?.part || available[0];
    state.extent=state.chosen?.scope || 'local';
    let timeline,curves,lastFrame=-1,sampling=false;
    // Scrubbing the graph samples one edit. Crossing another edit must not change the
    // horizontal scale under the pointer, or redirect a handle move to that other edit.
    const graphRow=()=>(curves?.root.open && list.rows.find(d=>d.id===state.graphId)) || state.chosen;
    const occupied=()=>gesture.active || !!timeline?.dragging;
    const split=()=>{ if (!occupied()) stage.dualView(!stage.dual); };
    function syncFrame() {
      if (!handle || stage.playing || stage.frame===lastFrame || gesture.active) return;
      lastFrame=stage.frame;
      state.chosen=list.rows.find(d=>d.part===state.active && d.frame===stage.frame) || null;
      state.extent=state.chosen?.scope || state.extent;
      if (!sampling) state.graphId=state.chosen?.id;
      paint();
    }
    function pauseEditing() {
      state.replay=false;
      stage.pause();
      syncFrame();
    }
    const seek=(at,sample=false)=>{
      if (gesture.active) return;
      state.replay=false;
      sampling=sample;
      try { stage.seek(at); syncFrame(); }
      finally { sampling=false; }
    };
    function choose(drag) {
      if (occupied() || !list.rows.includes(drag)) return;
      state.replay=false; state.graphId=drag.id;
      state.chosen=drag; state.active=drag.part; state.extent=drag.scope;
      stage.seek(drag.frame); paint();
    }
    function select(part) {
      if (occupied() || state.keeping) return;
      pauseEditing();
      state.active=part;
      state.chosen=list.rows.find(d=>d.part===part && d.frame===stage.frame) || null;
      state.graphId=state.chosen?.id;
      state.extent=state.chosen?.scope || (allowed(part).includes(state.extent)?state.extent:'local');
      paint(); redraw();
    }
    const companion=drag=>list.rows.find(d=>d.id===drag.followId && d.part===endOf(drag.part) && d.frame===drag.frame);
    function unlink(drag) {
      for (const d of list.rows) if (d.followId===drag.id) delete d.followId;
    }
    function setScope(scope) {
      if (state.keeping || occupied() || !allowed(state.active).includes(scope)) return;
      pauseEditing();
      state.extent=scope;
      const row=graphRow();
      if (!row || row.scope===scope) { paint(); return; }
      const end=companion(row);
      unlink(row);
      row.scope=scope;
      if (end) end.scope=scope;
      changed(true);
    }
    function preview() {
      const row=graphRow();
      if (!row || !state.found || occupied()) return;
      state.replay=false;
      const [a,b]=list.span(row);
      stage.previewOnce(Math.max(0,a-15),Math.min(frames-1,b+15),row.frame);
    }
    function tool(key) {
      if (state.keeping || occupied() || (key==='r'?!angleLimits[state.active]:angleLimits[state.active] && !endOf(state.active))) return;
      pauseEditing();
      stage.canvas?.focus({preventScroll:true});
      handle.tool(state.active,key);
    }
    const inspector=createInspector({applyValues:values=>edits.applyValues(values),tool,alive,pause:pauseEditing,brief:()=>{
      if (state.keeping || occupied()) return '';
      return motionDragBrief({frame:stage.frame,frames,fps:scene.fps,active:state.active,scope:graphRow()?.scope || state.extent,chosen:graphRow(),
        rows:list.rows.filter(list.moved),locale:getLocale(),words});
    }});
    const panel=createPanel({...inspector,available,last:frames-1,select,scope:setScope,split,preview,choose,undo:()=>undo(false),redo:()=>undo(true),
      canRedo:()=>!state.keeping && history.canRedo,keep:()=>{ if (!state.keeping) saving=keep('keep'); },leave:()=>back(stage.frame)});
    host.replaceChildren(stageHost,panel.root);
    markAbove(panel.root,'has-editor','.hl-backdrop,.hl-dialog,.hl-work-body,.hl-split,.hl-pane,.hl-take,.hl-look-stage','.md-panel');   // css/views/hyperlink.css
    stage=mountStage(stageHost,{takes:[{scene,label}],signal:life.signal,label,autoplay:false,fitMargin:1.16,
      editor:{root:host,focus:()=>point(state.active),busy:occupied},onFrame:f=>{ timeline?.at(f); curves?.at(f); },onDraw:(matrix,other)=>{
      if (handle && stage.playing && document.activeElement?.closest?.('.md-handles') && stage.root.contains(document.activeElement))
        stage.canvas.focus({preventScroll:true});
      handle?.seenBy(matrix,other,stage.playing); panel.view(!!other);
      syncFrame();
    }});
    if (!stage) { back(frame); return; }
    const redraw=()=>stage.set({}), glide=createGlide(person,redraw);
    panel.auto.addEventListener('change',()=>{ state.replay=false; });
    stage.root.addEventListener?.('hl:pause',()=>{ state.replay=false; },{signal:life.signal});
    stage.set({shadow:shadowOf(scene,redraw)});
    stage.follow(true);   // near the person: a hand is pulled more finely there
    stage.frameAll(true);
    const gesture=createGesture(life.signal,()=>{
      glide.stop();
      const rows=structuredClone(list.rows), selected=list.rows.indexOf(state.chosen), pose=person.world.slice(), checked=state.found, savedKey=state.key, selectedPart=state.active, previousScope=state.extent, previousGraph=state.graphId;
      return ()=>{
        state.turn++; clearTimeout(state.typing); pump.cancel(); glide.stop();
        state.holding=null; state.active=selectedPart; state.extent=previousScope; state.replay=false; handle.clear();
        list.rows.splice(0,list.rows.length,...rows);
        state.chosen=rows[selected] || null;
        state.graphId=previousGraph;
        state.key=savedKey; state.found=checked; state.asleep=false;
        person.world.set(pose);
        if (!alive()) return;
        paint(); redraw();
        if (state.found) tell(); else if (rows.length) void check(); else panel.say('');
      };
    });
    const original={...person,world:before};
    const base=(part,f)=>jointAt(original,frames,f,joints[part]);
    const warning=el('div','md-key-warning');
    warning.setAttribute('role','status');
    function operate(drag,action,at) {
      if (state.keeping || occupied()) return false;
      stage.pause();
      const result=editKey(list,drag,action,at,frames,base);
      warning.textContent=result.error?words(result.error):'';
      if (result.error) return false;
      if (result.unchanged) { choose(drag); return true; }
      state.replay=false;
      state.chosen=result.selected;
      state.graphId=state.chosen?.id;
      if (state.chosen) choose(state.chosen);
      else { state.active=drag.part; state.extent=drag.scope; stage.seek(drag.frame); }
      changed(true);
      return true;
    }
    function curveEdit(drag,field,value,done) {
      if (state.keeping || timeline.dragging || !setCurveValue(list,drag,field,value,done)) return;
      state.replay=false; warning.textContent='';
      if (state.chosen && !list.rows.includes(state.chosen)) state.chosen=null;
      if (!list.rows.includes(drag)) state.graphId=state.chosen?.id;
      changed(done);
    }
    const reach=createReach(stage.root.querySelector('.ms-track'),frames-1,gesture,(drag,n,done)=>curveEdit(drag,'reach',n,done),pauseEditing);
    const actions=createKeyActions(frames-1,operate,choose);
    timeline=createTimeline({el,words,last:frames-1,seek,choose,span:list.span,pause:pauseEditing,busy:()=>gesture.active,
      canRetime:()=>!state.keeping,retime:(drag,at)=>operate(drag,'move',at),signal:life.signal,doc:document,win:window});
    curves=createDragCurves({el,words,gesture,frames,doc:document,pause:pauseEditing,seek:f=>seek(f,true),edit:curveEdit,actions:actions.root,
      canBezier:reply.parts?.some(p=>p.bezier===true)===true});
    curves.root.addEventListener('toggle',()=>{
      if (!alive()) return;
      state.graphId=state.chosen?.id;
      paint();
      if (curves.root.open) curves.root.scrollIntoView?.({block:'nearest'});
    });
    stage.root.querySelector('.ms-bar').after(timeline.root,curves.root,warning);
    follow([curves.root,curves.root.querySelector?.('.md-curve-body')],['open','hidden','data-expanded'],()=>{   // css/views/hyperlink.css puts the open graph beside the track
      stage.root.classList?.toggle('has-curves',curves.root.open && !curves.root.querySelector('.md-curve-body')?.hidden);
      stage.root.classList?.toggle('has-large-curves',curves.root.dataset.expanded==='true');
    });
    const point=part=>jointAt(person,frames,stage.frame,joints[part]);
    function pose(part) {
      const end=endOf(part), joint=joints[part];
      let at=state.holding?.part===part && !state.holding.angles?state.holding.position:point(part);
      if (part==='body') at=[at[0],at[1]-.27,at[2]];
      const axis=end?sub(point(end),jointAt(person,frames,stage.frame,person.parents[joint])):null;
      return {point:at,axis,heading:heading({frame:stage.frame})};
    }
    woken=()=>{ if (alive() && !state.keeping) { state.asleep=true; panel.say('opening',{undo:history.available}); } };
    const lock=on=>{ state.keeping=on; handle.lock(on); reach.lock(on); paint(); };
    const {pump,changed,check,keep,tell}=createDragFeedback({state,engine,stage,gesture,person,before,contacts,scene,glide,list,history,reply,panel,
      sessionId,item,life,alive,openClip,persist,showVersion,lock,paint,redraw,preview,occupied});
    const edits=createPoseEdits({state,stage,timeline,gesture,person,frames,joints,point,available,allowed,list,history,reply,panel,
      pauseEditing,select,unlink,changed,paint,redraw,check});
    handle=createHandles(stage.root.querySelector('.ms-view'),gesture,{available,pose,active:()=>state.active,select,...edits},life.signal);

    function undo(redo=false) {
      if (gesture.active) { gesture.cancel(); return; }
      if (state.keeping || timeline.dragging || !(redo?history.canRedo:history.available)) return;
      const selected=graphRow()?.id;
      if (redo) history.redo(); else history.undo();
      state.chosen=list.rows.find(d=>d.id===selected) || latest();
      state.graphId=state.chosen?.id; warning.textContent='';
      if (state.chosen) { state.active=state.chosen.part; state.extent=state.chosen.scope; stage.seek(state.chosen.frame); }
      else { stage.pause(); state.extent='local'; }
      state.replay=false;
      changed(true,false);
    }
    function paint() {
      const row=graphRow();
      reach.show(row);
      actions.paint(row,state.keeping,stage.frame);
      timeline.paint({rows:list.rows,chosen:row,frame:stage.frame});
      curves.paint(row,stage.frame,state.keeping);
      // Numeric pose inputs create or edit a pose at the playhead. The range and
      // key actions belong to the diamond selected in the graph and timeline.
      inspector.paint(state.active,stage.frame,state.chosen,state.keeping,!!state.holding);
      panel.paint({rows:list.rows,chosen:row,heading,found:state.found,taken:carried(scene,list.rows.filter(list.moved)),span:list.span,
        active:state.active,scope:row?.scope || state.extent,allowed:allowed(state.active),locked:state.keeping,playable:!!row});
    }
    bindDragShortcuts({host,state,timeline,gesture,stage,curves,actions,graphRow,operate,tool,setScope,split,undo,life});
    panel.say('');
    stage.seek(state.chosen?.frame ?? frame);
    paint();
    if (!state.chosen) return;
    // These were asked to be kept before the person left. Nothing changes until it is known what became of that.
    if (state.key) { lock(true); panel.say('keeping'); void check().then(()=>{ if (alive()) void keep('kept'); }); }
    else void check().then(()=>{ if (alive() && state.found && !state.turn) panel.status.prepend(words('again',{n:list.rows.length})); });
  }
  return {leave:()=>back(frame)};
}
