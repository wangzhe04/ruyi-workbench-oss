// The 3D player of a motion: orbit, play, scrub by frame, compare two takes in step. It draws in one canvas, only when
// something changed and only while it can be seen. Names and labels from a component are written as plain text.
import { el } from './util.js';
import { t } from './i18n.js';
import { sampleCamera, present, rowAt, jointAt } from './motion-stage-data.js';
import { markText } from './motion-stage-words.js';
import { openTake, createPainter, glideAt, placement, hidden, boundsTogether, looks, trailParts, sideCss, suitCount } from './motion-stage-scene.js';
import { createRenderer, canDraw } from './motion-stage-gl.js';
import { clamp, turn, perspective, lookAt, multiply, project, orbitEye, fitDistance, madd, sub, cross, normal } from './motion-stage-math.js';

const text=(key,values)=>t('hl.stage.'+key,values);
const speeds=[.1,.25,.5,1,1.5,2];
const lens=32;
const markTint={key:'#8ab4ff',warning:'#ffb020',review:'#ff7ab2',seam:'#c79bff',event:'#4fd1a5',takeoff:'#9fb0c8',landing:'#9fb0c8',contact:'#9fb0c8'};
const quietKinds=new Set(['contact','takeoff','landing']);
const views={corner:{yaw:.62,pitch:.16},front:{yaw:0,pitch:.06},side:{yaw:Math.PI/2,pitch:.06},top:{yaw:0,pitch:1.52}};

const shapes={
  play:['M8 5.5v13l10.5-6.5z'], pause:['M8 5.5v13','M16 5.5v13'], back:['M14.5 6l-6 6 6 6'], next:['M9.5 6l6 6-6 6'],
  loop:['M17 3.5l3 3-3 3','M4 11.5v-1a4 4 0 0 1 4-4h12','M7 20.5l-3-3 3-3','M20 12.5v1a4 4 0 0 1-4 4H4'],
  follow:['M12 3v4','M12 17v4','M3 12h4','M17 12h4','M12 7.6a4.4 4.4 0 1 0 0 8.8 4.4 4.4 0 0 0 0-8.8z'],
  show:['M4 7h9','M17 7h3','M4 12h3','M11 12h9','M4 17h9','M17 17h3','M15 5.2v3.6','M9 10.2v3.6','M15 15.2v3.6'],
  full:['M8 3.5H5A1.5 1.5 0 0 0 3.5 5v3','M16 3.5h3A1.5 1.5 0 0 1 20.5 5v3','M8 20.5H5A1.5 1.5 0 0 1 3.5 19v-3','M16 20.5h3a1.5 1.5 0 0 0 1.5-1.5v-3'],
  help:['M9.2 9.2a2.8 2.8 0 1 1 3.9 2.6c-.8.4-1.1.9-1.1 1.8','M12 17.2v.1','M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z']
};
function glyph(name) {
  const ns='http://www.w3.org/2000/svg', svg=document.createElementNS(ns,'svg');
  for (const [k,v] of Object.entries({viewBox:'0 0 24 24',width:18,height:18,fill:name==='play'?'currentColor':'none',stroke:'currentColor',
    'stroke-width':name==='pause'?3.2:1.75,'stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':'true'})) svg.setAttribute(k,v);
  for (const d of shapes[name]) { const p=document.createElementNS(ns,'path'); p.setAttribute('d',d); svg.append(p); }
  return svg;
}

// Bodies are grown in a worker and kept for the life of the page: the next take of the same character opens at once.
const bodies=new Map();
let worker=null, napping=0, ticket=0;
const waiting=new Map(), patience=45000;
function dropWorker(reason) {
  worker?.terminate();
  worker=null;
  for (const w of waiting.values()) { clearTimeout(w.timer); w.reject(Error(reason)); }
  waiting.clear();
}
function askWorker(recipe) {
  if (!worker) {
    worker=new Worker(new URL('./motion-stage-worker.js',import.meta.url),{type:'module'});
    worker.onmessage=({data})=>{
      const w=waiting.get(data.id);
      waiting.delete(data.id);
      clearTimeout(w?.timer);
      if (data.mesh) w?.resolve(data.mesh); else w?.reject(Error(data.error));
      clearTimeout(napping);
      if (!waiting.size) napping=setTimeout(()=>{ if (!waiting.size) { worker?.terminate(); worker=null; } },15000);
    };
    worker.onerror=event=>{ event.preventDefault?.(); dropWorker('worker'); };
  }
  return new Promise((resolve,reject)=>{
    const id=++ticket;
    waiting.set(id,{resolve,reject,timer:setTimeout(()=>dropWorker('time'),patience)});
    worker.postMessage({id,recipe});
  });
}
export function bodyFor(figure) {
  if (!bodies.has(figure.key)) {
    if (bodies.size>7) bodies.delete(bodies.keys().next().value);
    // Only when no worker could be started at all is the body grown here. What failed or took too long there would do so here too,
    // and the bones are a fair picture without it. It is tried again with the next player: a busy computer is not busy for ever.
    const body=Promise.resolve().then(()=>askWorker(figure.recipe))
      .catch(async error=>error.message==='worker'?(await import('./motion-stage-body.js')).buildBody(figure.recipe):null).catch(()=>null);
    bodies.set(figure.key,body);
    body.then(mesh=>{ if (!mesh && bodies.get(figure.key)===body) bodies.delete(figure.key); });
  }
  return bodies.get(figure.key);
}

// One picture surface is handed on from take to take, so the next candidate does not build its shaders again. It is given
// back a few seconds after the last player closed.
let spare=null;
function surface(events) {
  if (spare && !spare.renderer.lost) { const kept=spare; spare=null; clearTimeout(kept.timer); kept.events.current=events; return kept; }
  const holder={current:events}, canvas=el('canvas');
  const renderer=createRenderer(canvas,{onLost:()=>holder.current?.onLost(),onBack:()=>holder.current?.onBack()});
  return renderer?{canvas,renderer,events:holder}:null;
}
// Called while the file of a take is still on its way: the programs are ready when it arrives.
export function warmStage() {
  if (spare || !canDraw()) return;
  try { spare=surface(null); } catch { spare=null; }
  if (spare) { const kept=spare; kept.timer=setTimeout(()=>{ if (spare===kept) spare=null; kept.renderer.dispose(); },15000); }
}
function release(kept) {
  kept.events.current=null;
  kept.renderer.keepOnly([]);
  kept.canvas.remove();
  if (spare || kept.renderer.lost) { kept.renderer.dispose(); return; }
  spare=kept;
  kept.timer=setTimeout(()=>{ if (spare===kept) spare=null; kept.renderer.dispose(); },4000);
}
// How somebody likes to look at motions stays for the next one.
const taste={shape:'body',ghosts:false,contacts:true,grid:true,things:true,trails:new Set(),speed:1,loop:true,angle:'corner'};

const still=()=>matchMedia('(prefers-reduced-motion: reduce)').matches;
function pageIsLight(host) {
  const c=/(\d+(?:\.\d+)?)[ ,]+(\d+(?:\.\d+)?)[ ,]+(\d+(?:\.\d+)?)/.exec(getComputedStyle(host).backgroundColor);
  if (c && !/, 0\)$/.test(getComputedStyle(host).backgroundColor)) return (+c[1]*.3+ +c[2]*.59+ +c[3]*.11)>128;
  return document.documentElement.dataset.theme==='light';
}

function closeUp(opened) { // the group around the moving middle
  let away=0;
  const hip=[0,0,0];
  for (const o of opened) for (let f=0;f<o.scene.frames;f+=Math.max(1,o.scene.frames>>4)) {
    const c=glideAt(o,f);
    for (const p of o.people) if (present(p.person,f)) { jointAt(p.person,o.scene.frames,f,p.hips,hip); away=Math.max(away,Math.hypot(hip[0]-c[0],hip[2]-c[2])); }
  }
  const tall=Math.max(...opened.map(o=>o.height))/2+.12;
  return {tall,wide:away+.55};
}

function paintContacts(lead,x,h,bar2) {
  const walkers=lead.people.filter(p=>p.seat===0 && p.person.contacts).map(p=>p.person);
  const feet=f=>{ const p=walkers.find(w=>present(w,f)); return p?p.contacts[rowAt(p,lead.scene.frames,f)]:0; };
  if (walkers.length) for (const [bits,y,color] of [[3,h-8,sideCss.left],[12,h-4,sideCss.right]]) {
    let from=-1;
    for (let f=0;f<=lead.scene.frames;f++) {
      const on=f<lead.scene.frames && (feet(f)&bits)!==0;
      if (on && from<0) from=f;
      if (!on && from>=0) { bar2(x(from),x(Math.max(from+.4,f-1)),y,2.5,color,1); from=-1; }
    }
  }
}

function pixelSize(w,h,quality) {
  const dense=Math.min(2,window.devicePixelRatio || 1)*quality, cap=Math.min(1,Math.sqrt(3.2e6/(w*h*dense*dense)));
  return [Math.max(1,Math.round(w*dense*cap)),Math.max(1,Math.round(h*dense*cap))];
}

function listChips(chips,allMarks,markWord,selectMark) {
  chips.replaceChildren();
  const first=allMarks.filter(m=>['warning','review','seam'].includes(m.kind)), list=(first.length?first:allMarks.filter(m=>!quietKinds.has(m.kind)));
  if (!list.length) { chips.hidden=true; return; }
  chips.append(el('span','ms-chips-title',text(first.length?'lookAt':'poses')));
  let shown=first.length?6:4;
  const more=el('button','ms-chip ms-more');
  more.type='button';
  const fill=()=>{
    chips.querySelectorAll('.ms-chip').forEach(c=>c.remove());
    list.slice(0,shown).forEach(m=>{
      const b=el('button','ms-chip');
      b.type='button';
      const dot=el('span','ms-dot');
      dot.style.background=markTint[m.kind];
      const {short:word,plain,full}=markWord(m);
      // A place without its own words is just its frame. The heading already says why it is listed.
      b.append(dot,...(plain?[el('span','',text('frameAt',{frame:m.sourceFrame}))]:[el('span','',word),el('span','ms-number',String(m.sourceFrame))]));
      b.title=(full || word)+' · '+text('goTo',{frame:m.sourceFrame});
      b.dataset.frame=String(m.sourceFrame);
      b.onclick=()=>selectMark(m);
      chips.append(b);
    });
    if (list.length>shown) { more.textContent=text('more',{n:list.length-shown}); chips.append(more); }
  };
  more.onclick=()=>{ shown=list.length; fill(); };
  fill();
}

function drawStageLane(track,lane,root,allMarks,lead,show,{last,range,time}) {
  const w=track.clientWidth, h=track.clientHeight, dense=Math.min(2,window.devicePixelRatio || 1);
  if (!w || !h) return;
  const side=8, wide=Math.round((w+side*2)*dense), tall=Math.round(h*dense);
  if (lane.width!==wide || lane.height!==tall) { lane.width=wide; lane.height=tall; }
  const c=lane.getContext('2d'), css=getComputedStyle(root), x=f=>last?f/last*w:0;
  c.setTransform(dense,0,0,dense,side*dense,0);
  c.clearRect(-side,0,w+side*2,h);
  const mid=h*.52, bar2=(a,b,y,t2,color,r=2)=>{ c.fillStyle=color; c.beginPath(); c.roundRect(a,y,Math.max(1.5,b-a),t2,r); c.fill(); };
  bar2(0,w,mid-3,6,css.getPropertyValue('--ms-rail'),3);
  if (range[0]>0 || range[1]<last) bar2(x(range[0]),x(range[1]),mid-3,6,css.getPropertyValue('--ms-range'),3);
  bar2(x(range[0]<=time?range[0]:0),x(Math.round(time)),mid-3,6,css.getPropertyValue('--ms-fill'),3);
  for (const m of allMarks) if (m.end>m.frame+1 && m.end-m.frame<last*.7) bar2(x(m.frame),x(m.end),mid-6,12,markTint[m.kind]+'55',2);
  for (const m of allMarks) {
    if (quietKinds.has(m.kind)) continue;
    c.fillStyle=markTint[m.kind];
    c.beginPath();
    if (m.kind==='key') { const y=6; c.moveTo(x(m.frame),y-3.6); c.lineTo(x(m.frame)+3.6,y); c.lineTo(x(m.frame),y+3.6); c.lineTo(x(m.frame)-3.6,y); }
    else c.arc(x(m.frame),6,3.2,0,7);
    c.fill();
  }
  if (show.contacts) paintContacts(lead,x,h,bar2);
  const px=x(Math.round(time));
  c.fillStyle=css.getPropertyValue('--ms-head');
  c.beginPath(); c.arc(px,mid,6.5,0,7); c.fill();
  c.fillStyle=css.getPropertyValue('--ms-fill');
  c.beginPath(); c.arc(px,mid,3.4,0,7); c.fill();
}

function bindCameraInput({root,view,canvas,slider,menu,hint,editor,listen,show,camera,
  paneAngles,openMenu,zoom,pan,orbit,frameAll,frameSelection,lookFrom,releaseTrack}) {
  // ---- mouse and touch on the picture ---------------------------------------------------------------------------------
  const fingers=new Map();
  let pinch=0;
  const surfaceEvents=editor?view:canvas, pictureTarget=e=>e.target===canvas || (editor && e.target.closest('.md-handles'));
  surfaceEvents.addEventListener('contextmenu',e=>{ if (pictureTarget(e)) e.preventDefault(); },listen);
  function takePointer(e,alt=false) {
    if (editor?.busy?.()) return;
    const rect=show.dual && canvas.getBoundingClientRect();
    const angle=show.dual?(e.clientX<rect.left+rect.width/2?'front':'side'):null;
    const action=alt?['orbit','pan','zoom'][e.button]:e.button===0 && !e.shiftKey?'orbit':'pan';
    canvas.setPointerCapture(e.pointerId);
    fingers.set(e.pointerId,{x:e.clientX,y:e.clientY,action,alt,angle});
    canvas.focus({preventScroll:true});
    hint.hidden=true;
    openMenu(false);
    pinch=0;
  }
  // Alt belongs to the camera even over a joint or a rotation ring. Keep ownership until release
  // so letting go of Alt mid-gesture can never start moving the joint under the pointer.
  if (editor) view.addEventListener('pointerdown',e=>{
    if (!e.altKey || e.metaKey || e.ctrlKey || e.button>2 || !pictureTarget(e) || editor.busy?.()) return;
    e.preventDefault(); e.stopPropagation();
    takePointer(e,true);
  },{...listen,capture:true});
  canvas.addEventListener('pointerdown',e=>takePointer(e),listen);
  canvas.addEventListener('pointermove',e=>{
    const f=fingers.get(e.pointerId);
    if (!f || editor?.busy?.()) return;
    const dx=e.clientX-f.x, dy=e.clientY-f.y;
    f.x=e.clientX; f.y=e.clientY;
    if (!dx && !dy) return;
    if (fingers.size===1) {
      if (f.action==='zoom') zoom(Math.exp(clamp(dy-dx,-120,120)*.008));
      else if (f.action==='pan') pan(dx,dy,f.angle);
      else {
        // An explicit orbit leaves the fixed pair from the pane that was grabbed.
        if (f.alt && show.dual && f.angle) {
          show.dual=false;
          Object.assign(camera,paneAngles(f.angle));
        }
        orbit(dx*.0085,dy*.0065);
      }
      return;
    }
    if (fingers.size===2) {
      const [a,b]=[...fingers.values()], gap=Math.hypot(a.x-b.x,a.y-b.y);
      if (pinch) zoom(clamp(pinch/Math.max(1,gap),.8,1.25));
      pinch=gap;
      pan(dx/2,dy/2,f.angle);
    }
  },listen);
  const lift=e=>{ fingers.delete(e.pointerId); pinch=0; };
  canvas.addEventListener('pointerup',lift,listen);
  canvas.addEventListener('pointercancel',lift,listen);
  canvas.addEventListener('lostpointercapture',lift,listen);
  const releasePointers=()=>{ releaseTrack(); fingers.clear(); pinch=0; };
  window.addEventListener('blur',releasePointers,listen);
  canvas.addEventListener('dblclick',()=>frameAll(),listen);
  // The page keeps its own scrolling until the picture was clicked once.
  let hintTimer=0;
  surfaceEvents.addEventListener('wheel',e=>{
    if (!pictureTarget(e) || e.defaultPrevented || editor?.busy?.()) return;
    if (document.activeElement===canvas || e.ctrlKey || document.fullscreenElement===root || editor && (e.altKey || view.contains(document.activeElement))) {
      e.preventDefault(); zoom(Math.exp(clamp(e.deltaY,-120,120)*.0012)); return;
    }
    hint.hidden=false;
    clearTimeout(hintTimer);
    hintTimer=setTimeout(()=>{ hint.hidden=true; },1400);
  },{passive:false,...listen});

  // ---- keyboard ---------------------------------------------------------------------------------------------------------
  // Use physical keys (also with Num Lock off). The upper digit row and the ordinary period
  // retain their player commands. The containing editor can include a sibling inspector.
  const numpad={Numpad1:'front',Numpad3:'side',Numpad7:'top',NumpadDecimal:'focus',NumpadComma:'focus'};
  if (editor) (editor.root || root).addEventListener('keydown',e=>{
    if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.isComposing || e.keyCode===229 || e.target.isContentEditable ||
        (e.target.matches('input,textarea,select') && e.target!==slider) || menu.contains(e.target) || editor.busy?.()) return;
    // A camera drag must finish before a modal transform or a pane switch can take ownership.
    if (fingers.size) {
      if (/^[gr5]$/i.test(e.key)) { e.preventDefault(); e.stopPropagation(); }
      return;
    }
    if (!Object.hasOwn(numpad,e.code) || e.shiftKey) return;
    e.preventDefault(); e.stopPropagation();
    const action=numpad[e.code];
    if (action==='focus') frameSelection(); else lookFrom(action);
  },{...listen,capture:true});
  return {
    releasePointers,
    clearHint:()=>clearTimeout(hintTimer),
    ownsKey:e=>fingers.size>0 || Object.hasOwn(numpad,e.code)
  };
}

// takes: [{scene,label}] (up to three). marks: more places worth a look, in frames of the take: [{frame,end,kind,label}].
// editor (optional): {root, focus: () => selected point in metres, busy: () => a transform owns the input}.
// Returns null when this browser cannot draw, so the caller can show the film.
export function mountStage(host,{takes,marks=[],signal,onFrame,onRange,onClock,onPose,onDraw,difference,autoplay=true,label='',fitMargin=1,editor}) {
  if (!canDraw() || !takes?.length) return null;
  const root=el('div','ms'), view=el('div','ms-view'), names=el('div','ms-names'), life=new AbortController(), listen={signal:life.signal};
  let drawing=null;
  try { drawing=surface({onLost:()=>{ failed.hidden=false; },onBack:()=>{ failed.hidden=true; redraw(); }}); drawing?.renderer.prepare(); } catch (error) { console.warn('3D player:',error.message); drawing?.renderer.dispose(); drawing=null; }
  if (!drawing) return null;
  const {canvas,renderer}=drawing, uid='ms-'+(++ticket);
  canvas.tabIndex=0;
  canvas.setAttribute('role','img');
  canvas.setAttribute('aria-label',label || text('picture'));
  canvas.setAttribute('aria-describedby',uid+'-keys');

  const opened=takes.slice(0,3).map(({scene},i)=>openTake(scene,{suit:i}));
  const columns=opened.length, pair=columns>1, [lead,other]=opened, step=lead.scene.step, fps=lead.scene.fps;
  // All takes run on the clock of the first. Shorter takes wait in their last pose.
  const last=Math.max(0,...opened.map(o=>Math.round(o.scene.frames*fps/o.scene.fps)-1));
  const show={...taste,trails:new Set(taste.trails),layout:'side',align:true,camera:-1};
  const camera={target:[0,0,0],yaw:0,pitch:.16,distance:4}, goal={...camera};
  // Keep one near-plane distance above this take's floor, even at a level pitch.
  // Only the interactive camera uses this limit. Authored shots retain their own transforms.
  const floorY=lead.ground+.05;
  let time=0, playing=false, speed=taste.speed, loop=taste.loop, range=[0,last], follow=false, now=0, raf=0, seen=true, closed=false, eased=0, moved=false;
  let look=looks.dark, quality=1, slow=0, fast=0, shownFrame=-1;

  // ---- controls ----------------------------------------------------------------------------------------------------
  const control=(name,caption,action,extra='')=>{
    const b=el('button','ms-button '+extra);
    b.type='button';
    b.title=caption;
    b.setAttribute('aria-label',caption);
    b.append(glyph(name));
    b.onclick=action;
    return b;
  };
  const word=(caption,title,action)=>{ const b=el('button','ms-button ms-word',caption); b.type='button'; b.title=title; b.setAttribute('aria-label',title); b.onclick=action; return b; };
  const top=el('div','ms-tools ms-top'), failed=el('p','ms-failed',text('lost')), captions=opened.map(()=>el('p','ms-caption')), hint=el('p','ms-hint',text('wheel'));
  failed.hidden=hint.hidden=true;
  captions.forEach(c=>{ c.hidden=true; });
  failed.setAttribute('role','alert');
  const angles=el('div','ms-group');
  angles.setAttribute('role','group');
  angles.setAttribute('aria-label',text('angle'));
  const angleButtons=Object.keys(views).map((key,i)=>{
    const b=word(text('angle.'+key),text('angleFull.'+key)+' ('+(i+1)+')',()=>lookFrom(key));
    b.dataset.view=key;
    angles.append(b);
    return b;
  });
  const followButton=control('follow',text('follow')+' (F)',()=>setFollow(!follow));
  const menu=el('div','ms-menu'), menuButton=control('show',text('show'),()=>openMenu(menu.hidden));
  menu.hidden=true;
  menu.id=uid+'-menu';
  menuButton.setAttribute('aria-expanded','false');
  menuButton.setAttribute('aria-controls',menu.id);
  const fullButton=control('full',text('full'),()=>{ document.fullscreenElement===root?document.exitFullscreen():root.requestFullscreen?.().catch(()=>{}); });
  top.append(angles,followButton,menuButton,...(root.requestFullscreen?[fullButton]:[]));

  const layouts=el('div','ms-tools ms-layout');
  if (columns===2) {
    const group=el('div','ms-group');
    group.setAttribute('role','group');
    group.setAttribute('aria-label',text('layout'));
    for (const key of ['side','over']) {
      const b=word(text('layout.'+key),text('layoutFull.'+key),()=>{ show.layout=key; paintButtons(); tellPose(); frameAll(); });
      b.dataset.layout=key;
      group.append(b);
    }
    layouts.append(group);
  }

  const bar=el('div','ms-bar');
  const playButton=control('play',text('play'),()=>toggle(),'ms-play');
  const backButton=control('back',text('previous')+' (,)',()=>stepBy(-1)), nextButton=control('next',text('next')+' (.)',()=>stepBy(1));
  const track=el('div','ms-track'), lane=el('canvas'), slider=el('input','ms-slider');
  slider.type='range';
  slider.min='0';
  slider.max=String(last);
  slider.step='1';
  slider.value='0';
  slider.setAttribute('aria-label',text('frameSlider'));
  lane.setAttribute('aria-hidden','true');
  const tip=el('span','ms-tip');
  tip.hidden=true;
  const handles=[0,1].map(i=>{ const h=el('span','ms-handle'); h.dataset.end=i?'out':'in'; h.title=text(i?'loopEnd':'loopStart'); return h; });
  track.append(lane,slider,...handles,tip);
  const clock=el('span','ms-clock');
  const pace=el('select','ms-speed');
  pace.setAttribute('aria-label',text('speed'));
  pace.title=text('speed');
  for (const v of speeds) pace.add(new Option(v+'×',String(v),v===1,v===speed));
  pace.onchange=()=>{ speed=taste.speed=Number(pace.value); };
  const loopButton=control('loop',text('loop')+' (L)',()=>setLoop(!loop));
  bar.append(backButton,playButton,nextButton,track,clock,pace,loopButton);
  const chips=el('div','ms-chips'), said=el('p','ms-said');
  said.hidden=true;
  said.setAttribute('role','status');
  const keys=el('p','ms-keys',text('keys'));
  keys.id=uid+'-keys';
  view.append(canvas,names,layouts,top,menu,...captions,hint,failed);
  root.append(view,bar,chips,said,keys);

  // ---- places worth a look -----------------------------------------------------------------------------------------
  const markWord=m=>m.words ??= markText(m,t);
  const allMarks=[...lead.scene.marks,...marks.map(m=>({frame:Math.floor(m.frame/step),end:Math.max(Math.floor(m.frame/step)+1,Math.ceil((m.end ?? m.frame+1)/step)),
    kind:Object.hasOwn(markTint,m.kind)?m.kind:'review',label:String(m.label || '').slice(0,240),sourceFrame:m.frame,character:null}))]
    .filter(m=>m.frame>=0 && m.frame<=last).sort((a,b)=>a.frame-b.frame);
  const stops=[...new Set(allMarks.filter(m=>!quietKinds.has(m.kind)).map(m=>m.frame))];
  // What the engine wrote, whole, for the place that was opened. It leaves with the next move.
  let toldAt=null;
  function tellMark(m) {
    const {full}=markWord(m);
    toldAt=full?m.frame:null;
    said.hidden=!full;
    said.textContent=full;
  }
  // ---- menu --------------------------------------------------------------------------------------------------------
  function row(caption,...items) { const r=el('div','ms-row'); r.append(el('span','ms-row-name',caption),...items); return r; }
  function choices(name,options,value,pick) {
    const group=el('div','ms-group');
    group.setAttribute('role','group');
    group.setAttribute('aria-label',name);
    for (const [key,caption2] of options) {
      const b=el('button','ms-button ms-word',caption2);
      b.type='button';
      b.setAttribute('aria-pressed',String(value()===key));
      b.onclick=()=>{ pick(key); for (const other of group.children) other.setAttribute('aria-pressed',String(other===b)); };
      group.append(b);
    }
    return group;
  }
  function check(caption2,read,write) {
    const l=el('label','ms-check'), box=el('input');
    box.type='checkbox';
    box.checked=read();
    box.onchange=()=>{ write(box.checked); redraw(); };
    l.append(box,el('span','',caption2));
    return l;
  }
  function fillMenu() {
    const has={people:opened.some(o=>o.people.some(p=>p.figure)),things:opened.some(o=>o.things.length),contacts:opened.some(o=>o.people.some(p=>p.person.contacts))};
    menu.replaceChildren();
    if (has.people) menu.append(row(text('shape'),choices(text('shape'),['body','bones','both'].map(k=>[k,text('shape.'+k)]),()=>show.shape,k=>{ show.shape=taste.shape=k; redraw(); })));
    menu.append(row(text('trails'),...trailParts.map(k=>check(text('trail.'+k),()=>show.trails.has(k),on=>{ if (on) show.trails.add(k); else show.trails.delete(k); taste.trails=new Set(show.trails); }))));
    const extras=[check(text('ghosts'),()=>show.ghosts,on=>{ show.ghosts=taste.ghosts=on; })];
    if (has.contacts) extras.push(check(text('contacts'),()=>show.contacts,on=>{ show.contacts=taste.contacts=on; }));
    if (has.things) extras.push(check(text('things'),()=>show.things,on=>{ show.things=taste.things=on; }));
    extras.push(check(text('grid'),()=>show.grid,on=>{ show.grid=taste.grid=on; }));
    if (columns===2) extras.push(check(text('align'),()=>show.align,on=>{ show.align=on; if (!moved) frameAll(); }));
    menu.append(row(text('extras'),...extras));
    if (lead.scene.cameras.length) {
      const pick=el('select');
      pick.setAttribute('aria-label',text('camera'));
      pick.add(new Option(text('camera.free'),'-1'));
      if (lead.scene.cameras.length>1) pick.add(new Option(text('camera.cut'),'-2'));
      lead.scene.cameras.forEach((c,i)=>pick.add(new Option(c.name || text('camera.n',{n:i+1}),String(i))));
      pick.value=String(show.camera);
      pick.onchange=()=>{ show.camera=Number(pick.value); show.dual=false; paintButtons(); redraw(); };
      menu.append(row(text('camera'),pick));
    }
    const shot=el('button','ms-button ms-word ms-shot',text('picture.save'));
    shot.type='button';
    shot.onclick=savePicture;
    menu.append(row(text('picture.now'),shot),el('p','ms-help',text('keys')));
  }
  function savePicture() {
    draw();
    const out=el('canvas'), c=out.getContext('2d'), w=out.width=canvas.width, h=out.height=canvas.height;
    const sky=c.createRadialGradient(w/2,h*.18,0,w/2,h*.18,Math.hypot(w,h)*.75);
    look.backdrop.forEach((color,i)=>sky.addColorStop([0,.55,1][i],color));
    c.fillStyle=sky;
    c.fillRect(0,0,w,h);
    c.drawImage(canvas,0,0);
    out.toBlob(blob=>{
      if (!blob) return;
      const link=el('a'), url=URL.createObjectURL(blob);
      link.href=url;
      link.download='Ruyi-'+text('frameAt',{frame:source(time)}).replace(/\s+/g,'')+'.png';
      link.click();
      setTimeout(()=>URL.revokeObjectURL(url),1000);
    },'image/png');
    openMenu(false);
    menuButton.focus({preventScroll:true});
  }
  function openMenu(open) {
    menu.hidden=!open;
    menuButton.setAttribute('aria-expanded',String(open));
    if (open) { fillMenu(); menu.querySelector('button,input,select')?.focus({preventScroll:true}); }
  }

  // ---- time ----------------------------------------------------------------------------------------------------------
  const source=frame=>Math.round(frame)*step;
  function redraw() { if (!closed && !raf && seen && !document.hidden) raf=requestAnimationFrame(tick); }
  function report() {
    const f=Math.round(time);
    if (f===shownFrame) return;
    shownFrame=f;
    if (toldAt!==null && f!==toldAt) { toldAt=null; said.hidden=true; }
    slider.value=String(f);
    const seconds=(f/fps).toFixed(2)+' s';
    clock.textContent=source(f)+' / '+source(last)+' · '+seconds;
    slider.setAttribute('aria-valuetext',text('frameAt',{frame:source(f)})+', '+seconds);
    tellPose();
    paintLane();
    onFrame?.(source(f));
  }
  // The key pose a take is in. Side by side each half has its own line, laid over each other only the first take speaks.
  function tellPose() {
    const both=pair && show.layout==='side';
    captions.forEach((c,i)=>{
      const {scene}=opened[i], at=Math.round(Math.round(time)*scene.fps/fps), key=i && !both?null:scene.marks.filter(m=>m.kind==='key' && m.label && m.frame<=at).pop();
      c.hidden=!key || !!difference;
      if (key) c.textContent=(pair && !both?'A · ':'')+key.label;
    });
  }
  // For sound that runs along: the moment in seconds, whether it moves, and how fast.
  // The last pose still occupies a full frame. Keep its elapsed fraction on the clock
  // without sampling the pose, label or selection of the frame after the out point.
  let tail=0;
  const tell=()=>onClock?.({seconds:(time+tail)/fps,playing:playing && seen && !document.hidden,speed});
  function goTo(frame) { tail=0; time=clamp(frame,0,last); if (!playing) time=Math.round(time); redraw(); report(); tell(); }
  function stepBy(n) { pause(); goTo(Math.round(time)+n); }
  let preview=null;
  function pause() {
    preview=null;
    tail=0;
    if (!playing) return;
    playing=false;
    time=Math.round(time);
    paintButtons();
    redraw();
    tell();
  }
  const canPlay=()=>!closed && last>0 && !dragging && !editor?.busy?.() && !root.closest('.hl-backdrop[data-window="min"]');
  function play() {
    if (playing || !canPlay()) return;
    if (time>=range[1]-.01 || time<range[0]) time=range[0];
    playing=true;
    now=0;
    paintButtons();
    redraw();
  }
  const toggle=()=>playing?pause():play();
  function setLoop(on) { loop=taste.loop=on; paintButtons(); }
  function setRange(a,b,quiet=false) {
    if (preview) pause();
    const lo=clamp(Math.min(a,b),0,last), hi=clamp(Math.max(a,b),0,last);
    range=hi>lo?[lo,hi]:[0,last];
    if (time<range[0] || time>range[1]) goTo(range[0]);
    placeHandles();
    paintLane();
    const part=range[0]>0 || range[1]<last;
    if (!quiet) onRange?.(part?{startFrame:source(range[0]),endFrame:Math.min(lead.scene.sourceFrames,source(range[1])+step)}:null);
  }
  function placeHandles() {
    const part=range[0]>0 || range[1]<last;
    handles.forEach((h,i)=>{ h.style.left=(last?range[i]/last*100:0)+'%'; h.classList.toggle('ms-set',part); });
  }

  // ---- camera --------------------------------------------------------------------------------------------------------
  const activeMoment=()=>glideAt(lead,time);
  function sizeOf() {
    const w=Math.max(1,view.clientWidth), h=Math.max(1,view.clientHeight), split=pair && show.layout==='side';
    const stacked=split && w<h*1.25;
    return {w,h,split,stacked,aspect:split?(stacked?w/(h/columns):w/columns/h):w/h/(show.dual?2:1)};
  }
  // Half the height and half the width the picture has to hold: for one spot of the way, and for the whole way.
  const near=closeUp(opened), room=({min,max},ground)=>({tall:Math.max(near.tall,(max[1]-Math.min(ground,min[1]))/2+.12),
    wide:Math.max(.55,Math.hypot(max[0]-min[0],max[2]-min[2])/2+.2)});
  const alone=opened.map(o=>room(o.bounds,o.ground)), whole={tall:Math.max(...alone.map(r=>r.tall)),wide:Math.max(...alone.map(r=>r.wide))};
  const overlay=()=>show.align?placement({x:other.start[0],z:other.start[2],heading:other.heading},{x:lead.start[0],z:lead.start[2],heading:lead.heading}):null;
  function frameAll(jump=false) {
    const {aspect}=sizeOf();
    let need=whole, middle=lead.middle;
    if (pair && show.layout==='over') {
      const both=boundsTogether(lead,other,overlay());
      need=room(both,lead.ground);
      middle=both.min.map((v,k)=>(v+both.max[k])/2);
    }
    goal.distance=fitDistance(follow?near:need,lens,aspect,goal.pitch)*fitMargin;
    goal.target=follow?followTarget():middle.slice();
    moved=false;
    settle(jump);
  }
  function followTarget() { const c=activeMoment(); return [c[0],Math.max(floorY,lead.ground+lead.height*.3,c[1]*.92),c[2]]; }
  function settle(jump) {
    goal.target[1]=Math.max(floorY,goal.target[1]);
    if (jump || still()) { Object.assign(camera,{...goal,target:goal.target.slice()}); eased=0; }
    else eased=1;
    redraw();
  }
  function lookFrom(key) {
    show.dual=false;
    const v=views[key];
    taste.angle=key;
    goal.yaw=camera.yaw+turn(lead.heading+v.yaw-camera.yaw);
    goal.pitch=v.pitch;
    show.camera=-1;
    if (!moved) frameAll(); else settle(false);
    paintButtons(key);
  }
  function setFollow(on) { follow=on; frameAll(); paintButtons(); }
  function frameSelection() {
    const point=editor.focus?.();
    if (point?.length!==3 || !point.every(Number.isFinite)) return;
    pause();
    follow=false;
    show.camera=-1;
    const radius=clamp(lead.height*.18,.12,.45);
    goal.target=[...point];
    goal.distance=clamp(radius/(Math.tan(lens*Math.PI/360)*Math.min(1,sizeOf().aspect)),.5,60);
    moved=true;
    settle(true);
    paintButtons();
  }
  const paneAngles=angle=>({yaw:lead.heading+views[angle].yaw,pitch:views[angle].pitch});
  function orbit(dx,dy) {
    if (show.dual) return;
    show.camera=-1;
    goal.yaw=camera.yaw-=dx;
    goal.pitch=camera.pitch=clamp(camera.pitch+dy,0,1.54);
    moved=true; eased=0;
    paintButtons('');
    redraw();
  }
  function zoom(factor) { show.camera=-1; goal.distance=camera.distance=clamp(camera.distance*factor,.5,60); moved=true; eased=0; redraw(); }
  function pan(dx,dy,angle) {
    const eye=orbitEye(show.dual && angle?{...camera,...paneAngles(angle)}:camera);
    const z=normal(sub(eye,camera.target)), x=normal(cross([0,1,0],z),[1,0,0]), y=cross(z,x), unit=camera.distance*Math.tan(lens*Math.PI/360)*2/Math.max(1,sizeOf().h);
    show.camera=-1;
    if (follow) { follow=false; }
    camera.target=madd(madd(camera.target,x,-dx*unit),y,dy*unit);
    camera.target[1]=clamp(camera.target[1],floorY,lead.bounds.max[1]+3);
    goal.target=camera.target.slice();
    moved=true; eased=0;
    paintButtons('');
    redraw();
  }

  // ---- drawing -------------------------------------------------------------------------------------------------------
  const painters=opened.map(()=>createPainter()), tags=[];
  const viewMatrix=new Float32Array(16), lensMatrix=new Float32Array(16);
  function cameraFor(target,aspect,angle) {
    if (angle) {
      const eye=orbitEye({...camera,target,...paneAngles(angle)});
      return {eye,matrix:multiply(perspective(lens,aspect,.05,200,lensMatrix),lookAt(eye,target,[0,1,0],viewMatrix),new Float32Array(16))};
    }
    const shots=lead.scene.cameras, cut=shots.findIndex(c=>c.keys[0].frame<=time+.5 && c.keys[c.keys.length-1].frame>=time-.5);
    const shot=show.camera===-2?shots[Math.max(0,cut)]:shots[show.camera], fixed=shot?sampleCamera(shot,time):null;
    const eye=fixed?fixed.position:orbitEye({...camera,target}), aim=fixed?fixed.lookAt:target;
    // Straight down has no "up": keep the character's own front at the bottom of the picture.
    const down=!fixed && camera.pitch>1.45?[-Math.sin(camera.yaw),0,-Math.cos(camera.yaw)]:[0,1,0];
    return {eye,matrix:multiply(perspective(fixed?fixed.fov:lens,aspect,.05,200,lensMatrix),lookAt(eye,aim,down,viewMatrix),new Float32Array(16))};
  }
  function pictures(width,height) {
    const {split,stacked}=sizeOf(), out=[];
    const settings={look,shape:show.shape,things:show.things,contacts:show.contacts,trails:show.trails,ghosts:show.ghosts};
    const wrap=(pane,index,target,viewport,parts)=>{
      // Between two clips nobody is there. The light and the ground then stay where the camera looks.
      const empty=!Number.isFinite(pane.low[0]), low=empty?[target[0],target[2]]:pane.low, high=empty?low:pane.high, tall=empty?lead.ground+1.8:pane.top;
      const middle=[(low[0]+high[0])/2,(low[1]+high[1])/2], wide=Math.hypot(high[0]-low[0],high[1]-low[1])/2;
      const deep=Math.max(lead.spread,3)+6, ground=lead.ground;
      return {...painters[index].close(pane),viewport,look,camera:cameraFor(target,viewport[2]/viewport[3]),parts,lineWidth:2.2*height/Math.max(1,view.clientHeight),
        focus:{center:[middle[0],ground+Math.min(1.2,(tall-ground)*.5),middle[1]],radius:clamp(Math.max(wide,(tall-ground)*.6)+.5,1.2,9)},
        ground:{y:ground-(show.things && lead.things.some(x=>x.item.still)?.003:0),center:[target[0],target[2]],radius:clamp(deep,8,40),grid:show.grid,near:pane.near}};
    };
    const own=o=>clamp(time*(o.scene.fps/fps),0,o.scene.frames-1);
    const changes=difference?.weights(time/fps);
    if (split) {
      opened.forEach((o,i)=>{
        const box=stacked?[0,Math.round(height*i/columns),width,Math.floor(height/columns)]:[Math.round(width*i/columns),0,Math.floor(width/columns),height];
        const target=i?follow?(c=>[c[0],camera.target[1],c[2]])(glideAt(o,own(o))):camera.target.map((v,k)=>v+(k===1?0:o.middle[k]-lead.middle[k])):camera.target;
        out.push(wrap(painters[i].paint(o,own(o),{...settings,change:changes?.[i]}),i,target,box,[i]));
      });
    } else {
      const pane=painters[0].paint(lead,own(lead),{...settings,faint:!!difference && show.shape!=='bones'});
      if (show.shadow) painters[0].paint(show.shadow,own(show.shadow),{...settings,share:pane,shadow:true});
      if (pair) painters[0].paint(other,own(other),{...settings,share:pane,change:changes?.at(-1),faint:!difference && show.shape!=='bones',place:overlay()});
      const picture=wrap(pane,0,camera.target,[0,0,width,height],pair?[0,columns-1]:[0]);
      // The editor shares one pose, one frame clock and one set of buffers between the two cameras.
      if (show.dual && !pair) {
        const half=Math.floor(width/2);
        for (const [i,angle] of ['front','side'].entries()) {
          const w=i?width-half:half;
          out.push({...picture,viewport:[i*half,0,w,height],camera:cameraFor(camera.target,w/height,angle)});
        }
      } else out.push(picture);
    }
    return out;
  }
  function placeNames(panes,width,height) {
    let used=0;
    const put=(caption2,x,y,cls,color)=>{
      let tag=tags[used];
      if (!tag) { tag=el('span'); names.append(tag); tags.push(tag); }
      used++;
      tag.className=cls;
      if (tag.textContent!==caption2) tag.textContent=caption2;
      tag.style.setProperty('--ms-tag',color || 'transparent');
      tag.style.transform='translate('+x.toFixed(1)+'px,'+y.toFixed(1)+'px) translate(-50%,-100%)';
    };
    const ratio=view.clientWidth/width;
    for (const pane of panes) {
      const [x,y,w,h]=pane.viewport.map(v=>v*ratio);
      const alone=pane.parts.length===1;
      for (const head of pane.heads) { // only those who are there at this moment
        const at=project(pane.camera.matrix,head.at);
        const name=pair && !alone?takes[opened.indexOf(head.take)].label:head.take.crowd?/^(Character( \d+)?)?$/.test(head.name)?text('person',{n:head.seat+1}):head.name:'';
        if (!name || !at || at.x<0 || at.x>1 || at.y<.02 || at.y>1) continue;
        put(name,x+at.x*w,y+at.y*h,'ms-tag','var(--ms-suit-'+head.suit+')');
      }
      if (pair && alone) {
        const [part]=pane.parts, o=opened[part];
        put(takes[part].label+(time/fps>o.scene.frames/o.scene.fps?' · '+text('ended'):''),x+w/2,y+h-8,'ms-tag ms-take','var(--ms-suit-'+(part%suitCount)+')');
      }
    }
    tags.forEach((tag,i)=>{ tag.hidden=i>=used; });
  }
  function draw() {
    const w=view.clientWidth, h=view.clientHeight;
    if (!w || !h) return;
    const [width,height]=pixelSize(w,h,quality), panes=pictures(width,height);
    if (renderer.draw(width,height,panes)) { placeNames(panes,width,height); onDraw?.(panes[0].camera.matrix,show.dual?panes[1]?.camera.matrix:null); }
    onPose?.(playing ? null : panes[0],source(time),view);
  }
  function tick(at) {
    raf=0;
    if (closed || !root.isConnected || !seen || document.hidden) return;
    const past=now?Math.min(.1,(at-now)/1000):0;
    if (playing) {
      const end=preview?.end ?? range[1];
      let next=time+tail+past*speed*fps;
      if (preview && next>=end+1) {
        time=preview.back; pause();
      } else if (!preview && !loop && next>=end) {
        time=end; pause();
      } else {
        if (next>=end+1) next=range[0]+(next-range[0])%(end+1-range[0]);
        time=Math.min(end,next);
        tail=next-time;
      }
      judge(past);
    }
    now=playing || eased?at:0;
    if (follow) { const c=followTarget(); goal.target=c; if (!eased) camera.target=c; }
    if (eased) {
      const k=1-Math.exp(-past*11);
      let rest=0;
      for (const key of ['yaw','pitch','distance']) { const d=goal[key]-camera[key]; camera[key]+=d*k; rest+=Math.abs(d); }
      camera.target=camera.target.map((v,i)=>{ const d=goal.target[i]-v; rest+=Math.abs(d); return v+d*k; });
      if (rest<.004) { eased=0; Object.assign(camera,{...goal,target:goal.target.slice()}); }
    }
    draw();
    report();
    if (playing) tell();
    // Ending a preview can already have queued a draw via pause().
    if ((playing || eased) && seen) redraw();
  }
  // Fewer pixels when this computer cannot keep up, more again when it can.
  function judge(past) {
    if (past<=0 || past>=.1) return;
    if (past>.024) { slow++; fast=0; } else { fast++; slow=Math.max(0,slow-.5); }
    if (slow>24 && quality>.55) { quality=Math.max(.55,quality*.82); slow=0; }
    else if (fast>900 && quality<1) { quality=Math.min(1,quality*1.15); fast=0; }
  }

  // ---- the track ------------------------------------------------------------------------------------------------------
  function paintLane() {
    drawStageLane(track,lane,root,allMarks,lead,show,{last,range,time});
  }
  const frameAtPointer=e=>{ const r=track.getBoundingClientRect(); return clamp(Math.round((e.clientX-r.left)/Math.max(1,r.width)*last),0,last); };
  const nearMark=e=>{ const r=track.getBoundingClientRect(), x=e.clientX-r.left; let best=null, gap=7;
    if (e.clientY-r.top>13) return null;
    for (const m of allMarks) { if (quietKinds.has(m.kind)) continue; const d=Math.abs((last?m.frame/last*r.width:0)-x); if (d<gap) { gap=d; best=m; } }
    return best; };
  let dragging=null;
  track.addEventListener('pointerdown',e=>{
    if (e.button || e.isPrimary===false || dragging || editor?.busy?.()) return;
    const handle=e.target.closest?.('.ms-handle'), mark=!handle && nearMark(e);
    try { track.setPointerCapture(e.pointerId); } catch { return; }
    dragging={id:e.pointerId,kind:handle?handle.dataset.end:'time'};
    slider.focus({preventScroll:true});
    e.preventDefault();
    pause();
    if (handle) return;
    if (mark) { dragging=null; goTo(mark.frame); tellMark(mark); } else goTo(frameAtPointer(e));
  });
  track.addEventListener('pointermove',e=>{
    if (dragging && dragging.id!==e.pointerId) return;
    if (dragging && e.pointerType==='mouse' && !(e.buttons&1)) dragging=null;
    const f=frameAtPointer(e), mark=nearMark(e);
    tip.hidden=false;
    tip.textContent=(mark?markWord(mark).short+' · ':'')+text('frameAt',{frame:source(mark?mark.frame:f)});
    tip.style.left=clamp((mark?mark.frame:f)/Math.max(1,last)*100,4,96)+'%';
    if (dragging?.kind==='time') goTo(f);
    else if (dragging?.kind==='in') setRange(Math.min(f,range[1]-1),range[1]);
    else if (dragging?.kind==='out') setRange(range[0],Math.max(f,range[0]+1));
  });
  const letGo=e=>{ if (dragging?.id===e.pointerId) { dragging=null; tip.hidden=true; } };
  for (const event of ['pointerup','pointercancel','lostpointercapture']) track.addEventListener(event,letGo);
  track.addEventListener('pointerleave',()=>{ if (!dragging) tip.hidden=true; });
  track.addEventListener('dblclick',()=>setRange(0,last));
  slider.oninput=()=>{ pause(); goTo(Number(slider.value)); };

  const cameraInput=bindCameraInput({root,view,canvas,slider,menu,hint,editor,listen,show,camera,
    paneAngles,openMenu,zoom,pan,orbit,frameAll,frameSelection,lookFrom,
    releaseTrack:()=>{ dragging=null; tip.hidden=true; }});
  const {releasePointers}=cameraInput;
  root.addEventListener('keydown',e=>{
    if (dragging && e.target===slider) { e.preventDefault(); e.stopPropagation(); return; }
    if (editor && (editor.busy?.() || cameraInput.ownsKey(e))) return;
    if (e.key==='Escape' && !menu.hidden) { e.preventDefault(); e.stopPropagation(); openMenu(false); menuButton.focus(); return; }
    if (e.altKey || e.metaKey || e.ctrlKey) return;
    const on=e.target, typing=on.matches('select,input[type=checkbox]') || menu.contains(on), press=on.tagName==='BUTTON';
    const at=on===canvas || on===slider, key=e.key.length===1?e.key.toLowerCase():e.key;
    const jump=dir=>{ const f=Math.round(time), to=dir>0?stops.find(m=>m>f):stops.filter(m=>m<f).pop(); if (to!==undefined) { pause(); goTo(to); } };
    const table={
      ' ':()=>toggle(), k:()=>toggle(), ',':()=>stepBy(-1), '.':()=>stepBy(1), l:()=>setLoop(!loop), f:()=>setFollow(!follow), 0:()=>frameAll(),
      1:()=>lookFrom('corner'), 2:()=>lookFrom('front'), 3:()=>lookFrom('side'), 4:()=>lookFrom('top'),
      '[':()=>setRange(Math.round(time),range[1]), ']':()=>setRange(range[0],Math.round(time)),
      a:()=>orbit(-.14,0), d:()=>orbit(.14,0), w:()=>orbit(0,.1), s:()=>orbit(0,-.1), '+':()=>zoom(.88), '=':()=>zoom(.88), '-':()=>zoom(1.14),
      ...(at?{ArrowLeft:()=>stepBy(e.shiftKey?-10:-1),ArrowRight:()=>stepBy(e.shiftKey?10:1),ArrowUp:()=>jump(1),ArrowDown:()=>jump(-1),Home:()=>{ pause(); goTo(0); },End:()=>{ pause(); goTo(last); }}:{})
    };
    if (e.isComposing || e.keyCode===229 || typing || press && (e.key===' ' || e.key==='Enter') || !Object.hasOwn(table,key)) return;
    e.preventDefault();
    e.stopPropagation();
    table[key]();
  });
  const outside=e=>{ if (!menu.hidden && !menu.contains(e.target) && !menuButton.contains(e.target)) openMenu(false); };
  document.addEventListener('pointerdown',outside,listen);

  // ---- state of the buttons ------------------------------------------------------------------------------------------------
  let angle=taste.angle;
  function paintButtons(key) {
    if (key!==undefined) angle=key;
    playButton.replaceChildren(glyph(playing?'pause':'play'));
    playButton.title=text(playing?'pause':'play')+' ('+text('space')+')';
    playButton.setAttribute('aria-label',text(playing?'pause':'play'));
    loopButton.setAttribute('aria-pressed',String(loop));
    followButton.setAttribute('aria-pressed',String(follow));
    angleButtons.forEach(b=>b.setAttribute('aria-pressed',String(!show.dual && b.dataset.view===angle)));
    view.classList.toggle('ms-split',!!show.dual || sizeOf().split);
    view.classList.toggle('ms-three',columns===3);
    view.classList.toggle('ms-stacked',sizeOf().stacked);
    layouts.querySelectorAll('[data-layout]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.layout===show.layout)));
  }

  // ---- life -----------------------------------------------------------------------------------------------------------------
  function theme() {
    look=pageIsLight(view)?looks.light:looks.dark;
    for (const [name,value] of Object.entries(look.page)) root.style.setProperty('--ms-'+name,value);
    paintLane();
    redraw();
  }
  const watchTheme=new MutationObserver(()=>requestAnimationFrame(theme));
  watchTheme.observe(document.documentElement,{attributes:true,attributeFilter:['data-theme','class','style']});
  let sized='';
  const watchSize=new ResizeObserver(()=>{
    const next=view.clientWidth+'x'+view.clientHeight;
    if (next===sized) { paintLane(); return; }
    const first=!sized;
    sized=next;
    if (first || !moved) frameAll(true); else redraw();
    paintButtons();
    paintLane();
  });
  const visible=()=>{
    now=0;
    if (seen && !document.hidden) { redraw(); return; }
    cancelAnimationFrame(raf); raf=0;
    releasePointers();
    if (playing) tell();
  };
  const watchSeen=new IntersectionObserver(entries=>{
    seen=entries[entries.length-1].isIntersecting;
    visible();
  });
  document.addEventListener('visibilitychange',visible,listen);
  function dispose() {
    if (closed) return;
    closed=true;
    if (playing) { playing=false; tell(); }
    cancelAnimationFrame(raf);
    cameraInput.clearHint();
    watchTheme.disconnect();
    watchSize.disconnect();
    watchSeen.disconnect();
    life.abort();
    if (document.fullscreenElement===root) document.exitFullscreen().catch(()=>{});
    release(drawing);
    root.remove();
  }
  signal?.addEventListener('abort',dispose,{once:true});

  host.replaceChildren(root);
  root.addEventListener('hl:pause',()=>{ releasePointers(); pause(); },listen);
  if (difference) time=clamp(Math.round(difference.at*fps),0,last);
  follow=lead.spread>3.4;
  camera.pitch=goal.pitch=views[taste.angle].pitch;
  camera.yaw=goal.yaw=lead.heading+views[taste.angle].yaw;
  if (lead.things.length && taste.angle==='corner') {
    // Start where the props hide the figure least. The usual side wins when it is about as good.
    const tries=[views.corner.yaw,-views.corner.yaw,1.25,-1.25,Math.PI-.7,.7-Math.PI].map((yaw,i)=>({yaw,cost:hidden(lead,lead.heading+yaw,.3,6)+i*.03}));
    const best=tries.reduce((a,b)=>b.cost<a.cost-.05?b:a);
    camera.yaw=goal.yaw=lead.heading+best.yaw;
    if (best.cost>.12) camera.pitch=goal.pitch=.34;
  }
  listChips(chips,allMarks,markWord,m=>{ pause(); goTo(m.frame); tellMark(m); });
  theme();
  placeHandles();
  frameAll(true);
  paintButtons();
  report();
  watchSize.observe(view);
  watchSize.observe(track);
  watchSeen.observe(view);
  const bodiesReady=Promise.all(opened.flatMap(o=>o.people.filter(p=>p.figure).map(async p=>{
    const mesh=await bodyFor(p.figure);
    if (closed || !mesh) return;
    p.mesh=mesh;
    redraw();
  })));
  if (autoplay && !still()) play();

  return {
    root, canvas, dispose, play, pause, paintLane, ready:bodiesReady,
    get frame() { return source(time); },
    get playing() { return playing; },
    get dual() { return !!show.dual; },
    dualView(on) {
      if (pair) return;
      show.dual=on;
      frameAll(true); paintButtons();
    },
    // All three positions are source frames, just like seek(). The end frame is included.
    previewOnce(first,end,back) {
      if (!canPlay() || ![first,end,back].every(Number.isFinite)) return;
      const sample=frame=>clamp(Math.floor(frame/step),0,last);
      const start=sample(first), stop=sample(end);
      if (stop<=start) return;
      pause(); play();
      preview={end:stop,back:sample(back)};
      goTo(start);
    },
    get quality() { return quality; },
    // Frames are frames of the take, also when the viewer file holds only every second one.
    seek(frame) { if (!Number.isSafeInteger(frame) || frame<0 || Math.floor(frame/step)>last) return false; pause(); goTo(Math.floor(frame/step)); return true; },
    // `quiet`: the caller knows the range already, in frames of the take. Told back, it would be rounded to the frames of the file.
    loopOver(start,end,quiet) { const a=Math.min(Math.floor(start/step),Math.max(0,last-1)); setRange(a,Math.max(a+1,Math.ceil(end/step)-1),quiet); setLoop(true); },
    clearRange(quiet) { setRange(0,last,quiet); },
    set(options) { Object.assign(show,options); redraw(); paintButtons(); },
    look:lookFrom, follow:setFollow, frameAll, draw:()=>{ cancelAnimationFrame(raf); raf=0; tick(performance.now()); }
  };
}
