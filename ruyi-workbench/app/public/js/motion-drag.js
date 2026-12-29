// Dragging a motion on its page: five handles on the figure, how far a drag reaches on the track, the old motion as a shadow, the list of
// drags, and [Keep]. The engine computes along (13cb); this page shows its answers and smooths between them. One person only.
import { el } from './util.js';
import { t } from './i18n.js';
import { api, apiErrorInfo } from './net.js';
import { text, button, feedback, progress } from './hyperlink-controls.js';
import { mountStage, bodyFor } from './motion-stage.js';
import { openTake } from './motion-stage-scene.js';
import { jointAt, limits } from './motion-stage-data.js';
import { headingOf, rolesOf } from './motion-stage-body.js';
import { project, clamp, sub, normal, madd } from './motion-stage-math.js';
import { parts, handles, dragScene, apply, pull, told, createList, editHistory, verdict, carried, through, savedDrags, saveDrags, longestReach } from './motion-drag-model.js';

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

// Only a release on the captured pointer commits a gesture.
export function createGesture(signal,snapshot,heldClass='md-held') {
  let owner=null;
  function finish(commit) {
    if (!owner) return;
    const {node,id,done,restore}=owner;
    owner=null;
    node.classList.remove(heldClass);
    try { node.releasePointerCapture(id); } catch { /* capture already lost */ }
    if (commit) done(); else restore();
  }
  const cancel=()=>finish(false), options={capture:true,signal};
  window.addEventListener('blur',cancel,{signal});
  window.addEventListener('pagehide',cancel,{signal});
  document.addEventListener('visibilitychange',()=>{ if (document.hidden) cancel(); },{signal});
  window.addEventListener('keydown',e=>{ if (owner && e.key==='Escape') { e.preventDefault(); e.stopImmediatePropagation(); cancel(); } },options);
  window.addEventListener('pointerdown',e=>{
    if (owner && owner.id!==e.pointerId) { e.preventDefault(); e.stopImmediatePropagation(); cancel(); }
  },options);
  signal.addEventListener('abort',cancel,{once:true});
  return {cancel,get active() { return !!owner; },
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
        node.addEventListener(type,e=>{ if (matches(e)) finish(type==='pointerup'); });
    }};
}

// Five round buttons over the picture. The mouse pulls one, the arrow keys move the one that has the focus.
function createHandles(view,gesture,{point,begin,move,end}) {
  const layer=el('div','md-handles'), buttons=new Map();
  let matrix=null, held=null;
  const size=()=>[Math.max(1,view.clientWidth),Math.max(1,view.clientHeight)];
  // Where on the picture a point is seen now, in pixels.
  const seen=p=>{ const at=project(matrix,p), [w,h]=size(); return at?[at.x*w,at.y*h]:[0,0]; };
  for (const part of parts) {
    const b=el('button','md-handle'), name=el('span','md-name',partName(part));
    b.type='button';
    b.hidden=true;
    b.dataset.part=part;
    b.title=words('handle',{part:partName(part)});
    b.setAttribute('aria-label',b.title);
    b.append(name);
    gesture.bind(b,e=>{
      if (!matrix || !begin(part)) return false;
      const at=seen(point(part));
      held={x:e.clientX-at[0],y:e.clientY-at[1],last:e.clientY};
      return true;
    },e=>{
      // The part stays under the pointer, also when the picture moves meanwhile. With Shift it goes nearer or away, and is held there anew.
      if (e.shiftKey) { move(from=>pull(matrix,from,0,e.clientY-held.last,...size(),true)); const at=seen(point(part)); held.x=e.clientX-at[0]; held.y=e.clientY-at[1]; }
      else move(from=>{ const at=seen(from); return pull(matrix,from,e.clientX-held.x-at[0],e.clientY-held.y-at[1],...size()); });
      held.last=e.clientY;
      place();
    },()=>end());
    b.addEventListener('keydown',e=>{
      const step={ArrowUp:[0,-4],ArrowDown:[0,4],ArrowLeft:[-4,0],ArrowRight:[4,0]}[e.key];
      if (!step || !matrix || e.altKey || e.ctrlKey || e.metaKey) return;
      e.preventDefault(); e.stopPropagation();
      if (gesture.active || !begin(part,true)) return;
      move(from=>madd(from,normal(sub(pull(matrix,from,...step,...size(),e.shiftKey && !!step[1]),from)),.01));
      end(true);
    });
    layer.append(b);
    buttons.set(part,b);
  }
  function place() {
    const [w,h]=size();
    for (const [part,b] of buttons) {
      const at=project(matrix,point(part));
      b.hidden=!at || !b.classList.contains('md-held') && (at.x<0 || at.x>1 || at.y<0 || at.y>1);
      if (!b.hidden) b.style.transform='translate('+(at.x*w).toFixed(1)+'px,'+(at.y*h).toFixed(1)+'px) translate(-50%,-50%)';
    }
  }
  view.append(layer);
  // The camera of the last picture. The handle that is held does not wait for the next one.
  return {lock(on) { for (const b of buttons.values()) b.disabled=on; }, seenBy(next) { matrix=next; place(); }};
}

// The part of the track that a drag reaches, with a grip at each end. Both ends move together: it fades out evenly before and after.
function createReach(track,last,gesture,widen) {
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
      if (locked || !shown) return false;
      x=e.clientX; reach=shown.reach;
      return true;
    },e=>{
      e.stopPropagation();
      const delta=(e.clientX-x)*last/Math.max(1,track.getBoundingClientRect().width);
      widen(shown,reach+(grip.dataset.end==='out'?delta:-delta),false);
    },()=>widen(shown,shown.reach,true));
    grip.addEventListener('keydown',e=>{
      const step={ArrowUp:1,ArrowDown:-1,ArrowRight:1,ArrowLeft:-1}[e.key]*(grip.dataset.end==='out'?1:-1);
      if (!step || !shown) return;
      e.preventDefault(); e.stopPropagation();
      if (!gesture.active) widen(shown,shown.reach+step,'soon');
    });
  }
  return {lock(on) { locked=on; band.classList.toggle('md-still',on); },
    show(drag) {
      shown=drag;
      band.hidden=!drag || last<1;
      if (band.hidden) return;
      const left=(drag.frame-drag.reach)/last*100;
      band.style.left=clamp(left,0,100)+'%';
      band.style.right=clamp(100-(drag.frame+drag.reach)/last*100,0,100)+'%';
      // The hill belongs to the whole reach, also where the take has ended.
      const wide=drag.reach*2/last*100, seen=100-Math.max(0,left)-Math.max(0,100-left-wide);
      svg.style.width=wide/Math.max(.1,seen)*100+'%';
      svg.style.left=Math.min(0,left)/Math.max(.1,seen)*100+'%';
      const {frame,reach}=drag, start=Math.max(0,frame-reach), end=Math.min(last,frame+reach);
      for (const grip of grips) {
        const first=grip.dataset.end==='in', at=first?start:end;
        grip.setAttribute('aria-valuemin',String(first?Math.max(0,frame-longestReach):Math.min(last,frame+1)));
        grip.setAttribute('aria-valuemax',String(first?Math.max(0,frame-1):Math.min(last,frame+longestReach)));
        grip.setAttribute('aria-valuenow',String(at));
        grip.setAttribute('aria-valuetext',words('range',{at,start,end,reach}));
      }
    }};
}

const describe=(drag,heading)=>{
  const ways=told(sub(drag.position,drag.from),heading).map(({way,cm})=>words('way.'+way,{cm}));
  return partName(drag.part)+words('colon')+(ways.length?ways.join(words('comma')):words('way.none'));
};
const jointText=({joint,...r})=>words('turn',{...r,joint:words('joint.'+joint)});
const issueText=r=>words('issue.'+r.key,{part:r.part?partName(r.part):'',thing:r.thing || words('thing'),frame:r.frame,cm:r.cm,joints:r.joints?.map(jointText).join(words('comma'))});

// What stands below the picture: the last drag in words, both numbers before and after, what did not work out, the list and the buttons.
function createPanel(actions) {
  const root=el('div','md-panel'), now=el('p','md-now'), numbers=el('div','md-numbers'), issues=el('ul','md-issues'), list=el('ol','md-list'), bar=el('div','hl-tools md-actions'), status=el('p','md-status');
  now.setAttribute('aria-live','polite');
  now.setAttribute('aria-atomic','true');
  status.setAttribute('role','status');
  const undo=button(words('undo'),actions.undo), keep=button(words('keep'),actions.keep,'primary'), leave=button(words('leave'),actions.leave);
  undo.dataset.go='undo'; keep.dataset.go='keep'; leave.dataset.go='leave';
  bar.append(undo,keep,leave);
  root.append(now,numbers,issues,list,bar,status);
  const line=(key,{before,after,worse,joint,frame})=>{
    const p=el('p','md-number'+(worse?' md-worse':''),words(key,{before,after}));
    if (joint) p.append(' ',words('where',{joint:words('joint.'+joint),frame}));
    return p;
  };
  return {root,status,
    paint({rows,chosen,heading,found,taken,span}) {
      now.textContent=chosen?describe(chosen,heading(chosen))+' · '+words('span',{frame:chosen.frame,start:span(chosen)[0],end:span(chosen)[1]}):words('hint');
      numbers.replaceChildren(...(found?[line('slide',found.slide),line('beyond',found.beyond)]:[]));
      issues.replaceChildren(...[...taken,...(found?found.issues:[])].map(r=>el('li','',issueText(r))));
      issues.hidden=!issues.childElementCount;
      list.hidden=rows.length<2;
      const inside=list.contains(document.activeElement);
      list.replaceChildren(...rows.map(drag=>{
        const row=el('li'), b=button(describe(drag,heading(drag))+' · '+words('at',{frame:drag.frame}),()=>actions.choose(drag));
        b.setAttribute('aria-pressed',String(drag===chosen));
        row.append(b);
        return row;
      }));
      if (inside) list.querySelector('[aria-pressed=true]')?.focus({preventScroll:true});
    },
    // `may`: which of the two buttons can be used now. Leaving is always possible.
    say(key,may={}) {
      status.replaceChildren(key?words(key):'');
      undo.disabled=!may.undo;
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

// item: the take. scene: what the page shows of it. leave(frame): back to the ordinary picture. openClip(ref): opens the new version.
export function mountDrag(host,{item,label,scene:shown,frame,sessionId,signal,current,leave,openClip}) {
  const life=new AbortController(), alive=()=>!life.signal.aborted && host.isConnected && current();
  signal.addEventListener('abort',()=>life.abort(),{once:true});
  let woken=()=>{}, saving;
  const engine=createEngine(item,sessionId,life.signal,()=>woken());
  life.signal.addEventListener('abort',()=>saving?saving.finally(engine.close):engine.close(),{once:true});
  const back=at=>{ life.abort(); leave(at); };
  const waiting=el('div','hl-look-wait md-wait');
  waiting.append(progress(words('opening')),button(words('leave'),()=>back(frame)));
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
  engine.open().then(reply=>{ if (alive()) begin(reply); }).catch(error=>{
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
  });

  function begin(reply) {
    const scene=dragScene(shown,reply), [person]=scene.characters, joints=handles(person), roles=rolesOf(person), before=person.world.slice(), contacts=person.contacts, {frames}=scene;
    const saved=savedDrags(scope,frames,storage), list=createList(frames,saved.drags), history=editHistory(list.rows), stageHost=el('div','md-stage');
    const persist=(key,clear)=>persistList(list,key,clear);
    // key: of the version that this list becomes. asleep: the engine is being opened again, and the page has said so.
    let chosen=list.rows.at(-1) || null, found=null, turn=0, key=saved.key, keeping=false, typing=0, holding=null, handle=null, stage=null, asleep=false;
    const heading=drag=>headingOf(roles,before.subarray(drag.frame*person.count*3,(drag.frame+1)*person.count*3));
    const panel=createPanel({undo,keep:()=>{ if (!keeping) saving=keep('keep'); },leave:()=>back(stage.frame),choose:drag=>{ if (gesture.active) return; chosen=drag; stage.seek(drag.frame); paint(); }});
    host.replaceChildren(stageHost,panel.root);
    stage=mountStage(stageHost,{takes:[{scene,label}],signal:life.signal,label,autoplay:false,onDraw:matrix=>handle?.seenBy(matrix)});
    if (!stage) { back(frame); return; }
    const redraw=()=>stage.set({}), glide=createGlide(person,redraw);
    stage.set({shadow:shadowOf(scene,redraw)});
    stage.follow(true);   // near the person: a hand is pulled more finely there
    stage.frameAll(true);
    const gesture=createGesture(life.signal,()=>{
      glide.stop();
      const rows=structuredClone(list.rows), selected=list.rows.indexOf(chosen), pose=person.world.slice(), checked=found, savedKey=key;
      return ()=>{
        turn++; clearTimeout(typing); pump.cancel(); glide.stop();
        holding=null;
        list.rows.splice(0,list.rows.length,...rows);
        chosen=rows[selected] || null;
        key=savedKey; found=checked; asleep=false;
        person.world.set(pose);
        if (!alive()) return;
        paint(); redraw();
        if (found) tell(); else if (rows.length) void check(); else panel.say('');
      };
    });
    const reach=createReach(stage.root.querySelector('.ms-track'),frames-1,gesture,(drag,n,done)=>{ if (keeping) return; list.widen(drag,n); changed(done); });
    handle=createHandles(stage.root.querySelector('.ms-view'),gesture,{
      point:part=>holding?.part===part?holding.position:jointAt(person,frames,stage.frame,joints[part]),
      begin:start, move:change=>{ holding.position=change(holding.position).map((v,k)=>clamp(v,k===1 && holding.part==='hips'?.15:-999,999)); changed(false); }, end:lift
    });
    woken=()=>{ if (alive() && !keeping) { asleep=true; panel.say('opening',{undo:history.available}); } };
    const pump=createPump(()=>{ const drags=list.wire(); return drags.length?engine.ask('move',{drags}):null; },
      answer=>{ if (!alive()) return; if (asleep) { asleep=false; panel.say('',{undo:history.available}); } arrive(answer); },broke);

    let origin;
    function start(part) {
      if (keeping) return false;
      stage.pause();
      const at=stage.frame;
      holding=list.add(part,at,jointAt(person,frames,at,joints[part]),chosen?.reach || usualReach);
      if (!holding) { panel.say('full',{undo:history.available,keep:!!found && reply.mayKeep}); return false; }
      origin=holding.position;
      chosen=holding;
      return true;
    }
    function lift(typed) {
      const done=holding;
      holding=null;
      if (!typed && !list.moved({...done,from:origin})) done.position=origin;
      if (list.moved(done)) { changed(typed?'soon':true); return; }
      // It is back where it was, and no drag. What was shown on the way is taken back, and the rest of the list is checked again.
      list.rows.splice(list.rows.indexOf(done),1);
      chosen=list.rows.at(-1) || null;
      if (found) paint(); else changed(true);
    }
    const arrive=answer=>glide.over(stage.frame,()=>apply(person,before,answer));
    function changed(done,record=true) {
      if (done && (!record || history.commit())) key='';
      turn++;
      found=null;
      paint();
      panel.say(asleep?'opening':'',{undo:history.available});
      clearTimeout(typing);
      if (done===true) void check(); else if (done==='soon') { persist(key); void pump.next(); typing=setTimeout(()=>void check(),350); } else void pump.next();
    }
    // The whole motion once more, from the motion itself. Until it is through nothing can be kept.
    let checking;
    async function check() {
      if (!alive() || gesture.active) return;
      const mine=turn, drags=list.wire(), say=()=>{ if (!keeping) panel.say(asleep?'opening':drags.length?'checking':'',{undo:history.available}); };
      persist(key);
      say();
      try {
        if (checking) await checking.catch(()=>{});
        await pump.idle();
        if (mine!==turn || !alive()) return;
        if (!drags.length) { person.contacts=contacts; stage.paintLane(); glide.over(stage.frame,()=>person.world.set(before)); return; }
        say();
        const answer=await (checking=engine.ask('check',{drags}));
        if (mine!==turn || !alive()) return;
        asleep=false;
        arrive(answer);
        glide.stop();
        stage.paintLane();
        const spans=drags.map(list.span);
        if (typeof answer.mayKeep==='boolean') reply.mayKeep=answer.mayKeep;
        found=verdict(answer);
        found.issues.push(...through(scene,before,Math.min(...spans.map(s=>s[0])),Math.max(...spans.map(s=>s[1]))+1));
        redraw();
        paint();
        tell();
      } catch (error) { if (mine===turn) broke(error); }
    }
    function undo() {
      if (gesture.active) { gesture.cancel(); return; }
      if (keeping || !history.available) return;
      const selected=chosen?.id;
      history.undo();
      chosen=list.rows.find(d=>d.id===selected) || list.rows.at(-1) || null;
      if (chosen) stage.seek(chosen.frame);
      changed(true,false);
    }
    const lock=on=>{ keeping=on; handle.lock(on); reach.lock(on); };
    // 'keep' makes the new version. 'kept' asks what became of it, when the person left meanwhile and has come back. It goes on without the page,
    // so the key stands beside the saved list before it begins, and the window is told when it ends (hyperlink-project.js).
    async function keep(action) {
      const drags=list.wire(), kept=detail=>window.dispatchEvent(new CustomEvent('motion:kept',{detail:{sessionId,away:!alive(),...detail}}));
      if (action==='keep' && (keeping || gesture.active || !found) || !drags.length) return;
      const fresh=!key;
      key ||= freshKey();
      const stored=action==='keep'?persist(key):true;
      lock(true);
      panel.say('keeping');
      try {
        if (!await stored) { if (fresh) key=''; lock(false); broke({code:'rlink.drag_unkept'},true); return; }
        const made=await engine.ask(action,{drags,key},{signal:undefined});
        if (made.none) {
          if (!alive()) return;
          lock(false);
          panel.say('unsent',{undo:history.available,keep:!!found && reply.mayKeep});
          if (!found) panel.status.append(' ',button(text('retry'),()=>void check()));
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
          if (fresh) { key=''; await persist(); }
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
      asleep=false;
      panel.say('',{undo:history.available,keep:mayAgain && !!found});
      feedback(panel.status,error);
      if (apiErrorInfo(error).code==='rlink.stale') panel.status.append(button(text('openReference'),()=>{ life.abort(); openClip(item.ref); }));
      else if (!mayAgain) panel.status.append(button(text('retry'),()=>void check()));
    }
    function paint() {
      reach.show(chosen);
      panel.paint({rows:list.rows,chosen,heading,found,taken:carried(scene,list.rows.filter(list.moved)),span:list.span});
    }
    // What the check came to. What is said about a new version stays.
    function tell() {
      if (!keeping) panel.say(!reply.mayKeep?'mayNot':found.issues.length || found.slide.worse || found.beyond.worse?'checkedBad':'checked',{undo:history.available,keep:reply.mayKeep});
    }
    host.addEventListener('keydown',e=>{
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.key.toLowerCase()!=='z') return;
      e.preventDefault(); e.stopPropagation();
      undo();
    },{signal:life.signal});
    panel.say('');
    stage.seek(chosen?.frame ?? frame);
    paint();
    if (!chosen) return;
    // These were asked to be kept before the person left. Nothing changes until it is known what became of that.
    if (key) { lock(true); panel.say('keeping'); void check().then(()=>{ if (alive()) void keep('kept'); }); }
    else void check().then(()=>{ if (alive() && found && !turn) panel.status.prepend(words('again',{n:list.rows.length})); });
  }
  return {leave:()=>back(frame)};
}
