// Dragging a motion on its page: what the page computes by itself. The motion comes from the engine (13cb); here is only what is shown of
// it, how far a pointer moves a hand, the list of drags, and the words of a check. No DOM.
import { parseView, viewSchema, sampleThing, jointAt, plainName } from './motion-stage-data.js';
import { rolesOf } from './motion-stage-body.js';
import { clamp, madd, sub, rotate, conjugate } from './motion-stage-math.js';

export const parts=['left-hand','right-hand','hips','left-foot','right-foot'];
export const longestReach=120, longestList=24;
const whole=(n,lo,hi)=>Number.isSafeInteger(n) && n>=lo && n<=hi;
const place=p=>Array.isArray(p) && p.length===3 && p.every(v=>Number.isFinite(v) && Math.abs(v)<1000);

// The joint behind each handle, or null for a skeleton without arms and legs.
export function handles(person) {
  const roles=rolesOf(person);
  return roles && {'left-hand':roles.L.hand,'right-hand':roles.R.hand,hips:roles.hips,'left-foot':roles.L.foot,'right-foot':roles.R.foot};
}

// The figure as the engine has it, in metres and on every frame, with the things of the take around it.
export function dragScene(scene,reply) {
  const own=parseView({schema:viewSchema,fps:reply.fps,frames:reply.frames,characters:[reply.character]}), [person]=own.characters, {step}=scene;
  person.world=placesOf(person,own.frames);
  person.offsets=person.origins=null;
  // A long take is thinned for the page: what stands beside the figure goes back to the frames of the take.
  const objects=step===1 && scene.frames===own.frames?scene.objects.map(item=>({...item})):scene.objects.map(item=>{
    const at={position:new Float32Array(3),rotation:new Float32Array(4)}, positions=new Float32Array(own.frames*3), rotations=new Float32Array(own.frames*4);
    for (let f=0;f<own.frames;f++) { sampleThing(item,scene.frames,f/step,at); positions.set(at.position,f*3); rotations.set(at.rotation,f*4); }
    return {...item,positions,rotations};
  });
  const last=own.frames-1, later=n=>Math.min(last,n*step);
  const things=(Array.isArray(reply.things)?reply.things.slice(0,64):[]).map(({name,held})=>({name:plainName(name),held:Array.isArray(held)?held:[]}));
  return {...own,objects,things,cameras:scene.cameras.map(c=>({...c,keys:c.keys.map(k=>({...k,frame:later(k.frame)}))})),
    marks:scene.marks.filter(m=>!m.character).map(m=>({...m,frame:later(m.frame),end:later(m.frame)+1,sourceFrame:later(m.frame),character:null}))};
}
function placesOf({offsets,origins,count},frames) {
  const world=new Float32Array(frames*count*3);
  for (let f=0;f<frames;f++) for (let i=0;i<count*3;i++) world[f*count*3+i]=origins[f*3+i%3]+offsets[f*count*3+i]*.001;
  return world;
}
// The changed frames of an answer in place of those before, everything else as it was before any drag.
export function apply(person,before,reply) {
  const row=person.count*3, frames=before.length/row, intervals=reply.intervals ?? [reply];
  if (!Array.isArray(intervals) || !whole(intervals.length,1,longestList)) throw Error('intervals');
  let previous=0;
  const updates=intervals.map(({first,end,origins,positions,contacts})=>{
    if (!whole(first,previous,frames-1) || !whole(end,first+1,frames)) throw Error('frames');
    previous=end;
    const part=parseView({schema:viewSchema,fps:30,frames:end-first,characters:[{joints:person.joints,parents:[...person.parents],origins,positions,contacts:first===0 && end===frames?contacts:null}]}).characters[0];
    if (part.contacts?.some(n=>n>15)) throw Error('contacts');
    return {first,places:placesOf(part,end-first),contacts:part.contacts};
  });
  if (updates[0].contacts) person.contacts=updates[0].contacts;
  person.world.set(before);
  for (const {first,places} of updates) person.world.set(places,first*row);
}

// What a hand or the body holds goes with its holder in the new version. Where, only the engine knows. While a drag moves the holder, the thing
// is not shown at its old place and not looked at by `through`. Returns what to say about it: which thing, and the part that takes it along.
export function carried(scene,drags) {
  const out=[];
  for (const {name,held} of scene.things) {
    const by=drags.find(d=>held.some(([joint,from,end])=>(d.part==='hips' || d.part===joint) && from<d.frame+d.reach && end>d.frame-d.reach));
    if (by) out.push({key:'carried',thing:name,part:by.part});
    for (const item of scene.objects) if (item.part===name || item.name===name) item.shown=by?[0,0]:null;
  }
  return out;
}

// Where a point goes that is pulled by this many pixels: as far from the eye as before, or with `deep` towards it and away.
export function pull(matrix,from,dx,dy,width,height,deep=false) {
  const row=i=>[matrix[i],matrix[4+i],matrix[8+i]], [across,up,ahead]=[row(0),row(1),row(3)];
  const w=ahead[0]*from[0]+ahead[1]*from[1]+ahead[2]*from[2]+matrix[15], size=v=>Math.hypot(...v);
  if (deep) return madd(from,ahead,-dy*2*w/(height*size(up)*size(ahead)));
  return madd(madd(from,across,dx*2*w/(width*size(across)**2)),up,-dy*2*w/(height*size(up)**2));
}

// How far and where to, as the person sees it: {way, cm}. `heading` is where the hips look, 0 is +Z.
export function told(change,heading) {
  const [x,y,z]=change, s=Math.sin(heading), c=Math.cos(heading), ways=[['up','down',y],['ahead','back',x*s+z*c],['left','right',x*c-z*s]];
  const precision=Math.hypot(...change)>.002 && ways.every(([, ,v])=>Math.abs(v)<.005)?10:1;
  return ways.map(([more,less,v])=>({way:v<0?less:more,cm:Math.round(Math.abs(v)*100*precision)/precision})).filter(r=>r.cm>0);
}

// The drags in their order. Each one starts from the motion itself: where the part was, where it was put, and how far that reaches in time.
const number=()=>Array.from(crypto.getRandomValues(new Uint8Array(8)),b=>b.toString(16).padStart(2,'0')).join('');
export function createList(frames,rows=[]) {
  const reachOf=n=>clamp(Math.round(n),1,longestReach), moved=d=>Math.hypot(...sub(d.position,d.from))>.002;
  return {
    rows, moved, revisions:loaded.get(rows) || new Map(),
    add(part,frame,from,reach) {
      const existing=rows.find(d=>d.part===part && d.frame===frame);
      if (existing) return existing;
      if (rows.length>=longestList) return null;
      const drag={id:number(),part,frame,reach:reachOf(reach),from:[...from],position:[...from]};
      rows.push(drag);
      return drag;
    },
    undo:()=>rows.pop(),
    widen(drag,reach) { drag.reach=reachOf(reach); },
    span:drag=>[Math.max(0,drag.frame-drag.reach),Math.min(frames-1,drag.frame+drag.reach)],
    wire:()=>rows.filter(moved).map(({part,frame,reach,position})=>({part,frame,reach,position:position.map(v=>Math.round(v*1e5)/1e5)}))
  };
}

// Only completed edits in this window belong to Undo.
export function editHistory(rows) {
  const past=[];
  let current=structuredClone(rows);
  return {
    get available() { return past.length>0; },
    commit() {
      if (JSON.stringify(rows)===JSON.stringify(current)) return false;
      past.push(current);
      current=structuredClone(rows);
      return true;
    },
    undo() {
      if (!past.length) return;
      current=past.pop();
      rows.splice(0,rows.length,...structuredClone(current));
    }
  };
}

// ---- what a check says -------------------------------------------------------------------------------------------
const tenth=n=>Math.round(n*10)/10;
// The two numbers that matter most, before and after, and everything that did not work out. A fault that the motion had before hides nothing:
// turned, slipped and sunk are compared joint by joint, foot by foot and frame by frame.
export function verdict({before,after,short,moved,turned=[],slipped=[],sunk=null}) {
  const degrees=n=>Math.min(180,Math.round(n));   // a joint that is folded over both ways counts twice: more than half a turn says nothing
  const slide={before:tenth(before.slideMetres*100),after:tenth(after.slideMetres*100),worse:after.slideMetres-before.slideMetres>.01};
  const worse=after.beyondDegrees-before.beyondDegrees>2, beyond={before:degrees(before.beyondDegrees),after:degrees(after.beyondDegrees),worse,...(worse?{joint:after.beyondJoint,frame:after.beyondFrame}:{})};
  const far=(key,rows)=>rows.map(r=>({key,part:r.part,frame:r.frame,cm:tenth(r.metres*100)})), joints=turned.filter(r=>r.joint!==beyond.joint);
  const issues=[...far('short',short),...far('moved',moved),...far('slipped',slipped)];
  if (joints.length) issues.push({key:'turned',joints:joints.map(r=>({joint:r.joint,frame:r.frame,before:degrees(r.before),after:degrees(r.after)}))});
  if (sunk) issues.push({key:'floor',...(sunk.part?{part:sunk.part}:{}),frame:sunk.frame,cm:tenth(sunk.metres*100)});
  return {slide,beyond,issues};
}
// Hands, feet and hips that are now inside a box of the take and were not before: the deepest place for each part and thing.
export function through(scene,before,first,end) {
  const [person]=scene.characters, joints=handles(person), old={...person,world:before}, at={position:new Float32Array(3),rotation:new Float32Array(4)}, found=new Map();
  const inside=(item,p)=>{ const local=rotate(conjugate([...at.rotation]),sub(p,[...at.position])); return Math.min(...item.shape.size.map((v,k)=>v/2-Math.abs(local[k]))); };
  for (const item of joints?scene.objects.filter(o=>o.shape.type==='box' && !o.shown):[]) for (let f=first;f<end;f++) {
    sampleThing(item,scene.frames,f,at);
    for (const part of parts) {
      const deep=inside(item,jointAt(person,scene.frames,f,joints[part])), key=part+' '+item.name;
      if (deep<.01 || deep-Math.max(0,inside(item,jointAt(old,scene.frames,f,joints[part])))<.01 || deep*100<=(found.get(key)?.cm || 0)) continue;
      found.set(key,{key:'through',part,thing:item.name,frame:f,cm:tenth(deep*100)});
    }
  }
  return [...found.values()];
}

// ---- the list of a take stays in this browser until it is kept or taken back ------------------------------------------
// Remember the exact revisions this window read or wrote, separately from Undo.
const loaded=new WeakMap();
const fields=({id,part,frame,reach,position,from})=>({id,part,frame,reach,position,from});
const shelf='ruyi.motionDrags', shelved=20;
const read=storage=>{ const raw=storage.getItem(shelf); try { const all=JSON.parse(raw || '{}'); return all && typeof all==='object' && !Array.isArray(all)?all:{}; } catch { return {}; } };
const stored=entry=>Array.isArray(entry?.drags)?entry.drags:[];
// The drags to go on with: those that are being kept, otherwise all.
export function savedDrags(scope,frames,storage=globalThis.localStorage) {
  const sound=d=>/^[a-f0-9]{16}$/.test(d?.id) && parts.includes(d.part) && whole(d.frame,0,frames-1) && whole(d.reach,1,longestReach) && place(d.position) && place(d.from);
  let all;
  try { all=read(storage); } catch { return {key:'',drags:[]}; }
  const rows=stored(all[scope]).filter(sound), last=rows.findLast(d=>/^[a-f0-9]{32}$/.test(d.key)), key=last?.key || '';
  const candidates=key?rows.filter(d=>d.key===key):rows;
  const selected=candidates.filter((d,i)=>i===candidates.findLastIndex(r=>r.part===d.part && r.frame===d.frame)).slice(-longestList);
  const drags=selected.map(fields);
  loaded.set(drags,new Map([[scope,new Map(selected.map(d=>[d.id,d]))]]));
  return {key,drags};
}
export function saveDrags(scope,{rows,revisions,moved},key='',storage=globalThis.localStorage) {
  try {
    const all=read(storage), drags=stored(all[scope]), known=new Map(revisions.get(scope));
    const next=new Map(rows.filter(moved).map(d=>[d.id,fields(d)]));
    for (const id of new Set([...known.keys(),...next.keys()])) {
      const old=known.get(id), row=next.get(id), index=old?drags.findIndex(d=>d?.id===old.id):-1;
      const same=index>=0 && JSON.stringify(drags[index])===JSON.stringify(old);
      if (!row) {
        if (same) drags.splice(index,1);
        known.delete(id);
        continue;
      }
      if (old && (old.key || '')===key && JSON.stringify(fields(old))===JSON.stringify({...row,id:old.id})) continue;
      // A competing edit gets its own revision and can be cleared independently.
      const idHere=same?old.id:old?number():id;
      const entry=structuredClone({...row,id:idHere,revision:number(),...(key?{key}:{})});
      if (same) drags[index]=entry; else drags.push(entry);
      known.set(id,entry);
    }
    delete all[scope];
    if (drags.length) all[scope]={at:Date.now(),drags};
    const names=Object.keys(all).sort((a,b)=>(all[b].at||0)-(all[a].at||0)).filter((n,i)=>i<shelved || stored(all[n]).some(d=>d?.key));
    storage.setItem(shelf,JSON.stringify(Object.fromEntries(names.map(n=>[n,all[n]]))));
    revisions.set(scope,known);
    return true;
  } catch { return false; }
}
