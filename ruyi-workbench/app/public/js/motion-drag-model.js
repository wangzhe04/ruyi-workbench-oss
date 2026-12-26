// Dragging a motion on its page: what the page computes by itself. The motion comes from the engine (13cb); here is only what is shown of
// it, how far a pointer moves a hand, the list of drags, and the words of a check. No DOM.
import { parseView, viewSchema, sampleThing, jointAt } from './motion-stage-data.js';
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
  const objects=step===1 && scene.frames===own.frames?scene.objects:scene.objects.map(item=>{
    const at={position:new Float32Array(3),rotation:new Float32Array(4)}, positions=new Float32Array(own.frames*3), rotations=new Float32Array(own.frames*4);
    for (let f=0;f<own.frames;f++) { sampleThing(item,scene.frames,f/step,at); positions.set(at.position,f*3); rotations.set(at.rotation,f*4); }
    return {...item,positions,rotations};
  });
  const last=own.frames-1, later=n=>Math.min(last,n*step);
  return {...own,objects,cameras:scene.cameras.map(c=>({...c,keys:c.keys.map(k=>({...k,frame:later(k.frame)}))})),
    marks:scene.marks.filter(m=>!m.character).map(m=>({...m,frame:later(m.frame),end:later(m.frame)+1,sourceFrame:later(m.frame),character:null}))};
}
function placesOf({offsets,origins,count},frames) {
  const world=new Float32Array(frames*count*3);
  for (let f=0;f<frames;f++) for (let i=0;i<count*3;i++) world[f*count*3+i]=origins[f*3+i%3]+offsets[f*count*3+i]*.001;
  return world;
}
// The changed frames of an answer in place of those before, everything else as it was before any drag.
export function apply(person,before,reply) {
  const {first,end}=reply, row=person.count*3, frames=before.length/row;
  if (!whole(first,0,frames-1) || !whole(end,first+1,frames)) throw Error('frames');
  const part=parseView({schema:viewSchema,fps:30,frames:end-first,characters:[{joints:person.joints,parents:[...person.parents],origins:reply.origins,positions:reply.positions}]}).characters[0];
  const places=placesOf(part,end-first);
  person.world.set(before);
  person.world.set(places,first*row);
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
  return ways.map(([more,less,v])=>({way:v<0?less:more,cm:Math.round(Math.abs(v)*100)})).filter(r=>r.cm>0);
}

// The drags in their order. Each one starts from the motion itself: where the part was, where it was put, and how far that reaches in time.
export function createList(frames,rows=[]) {
  const reachOf=n=>clamp(Math.round(n),1,longestReach), moved=d=>Math.hypot(...sub(d.position,d.from))>.002;
  return {
    rows, moved,
    add(part,frame,from,reach) {
      if (rows.length>=longestList) return null;
      const drag={part,frame,reach:reachOf(reach),from:[...from],position:[...from]};
      rows.push(drag);
      return drag;
    },
    undo:()=>rows.pop(),
    widen(drag,reach) { drag.reach=reachOf(reach); },
    span:drag=>[Math.max(0,drag.frame-drag.reach),Math.min(frames-1,drag.frame+drag.reach)],
    wire:()=>rows.filter(moved).map(({part,frame,reach,position})=>({part,frame,reach,position:position.map(v=>Math.round(v*1e5)/1e5)}))
  };
}

// ---- what a check says -------------------------------------------------------------------------------------------
const tenth=n=>Math.round(n*10)/10;
// The two numbers that matter most, before and after, and everything that did not work out.
export function verdict({before,after,short,moved}) {
  const degrees=n=>Math.min(180,Math.round(n));   // a joint that is folded over both ways counts twice: more than half a turn says nothing
  const slide={before:tenth(before.slideMetres*100),after:tenth(after.slideMetres*100),worse:after.slideMetres-before.slideMetres>.01};
  const worse=after.beyondDegrees-before.beyondDegrees>2, beyond={before:degrees(before.beyondDegrees),after:degrees(after.beyondDegrees),worse,...(worse?{joint:after.beyondJoint,frame:after.beyondFrame}:{})};
  const issues=[...short.map(r=>({key:'short',part:r.part,frame:r.frame,cm:tenth(r.metres*100)})),...moved.map(r=>({key:'moved',part:r.part,frame:r.frame,cm:tenth(r.metres*100)}))];
  if (after.lowestMetres<-.01 && after.lowestMetres<before.lowestMetres-.01) issues.push({key:'floor',frame:after.lowestFrame,cm:tenth(-after.lowestMetres*100)});
  return {slide,beyond,issues};
}
// Hands, feet and hips that are now inside a box of the take and were not before: the deepest place for each part and thing.
export function through(scene,before,first,end) {
  const [person]=scene.characters, joints=handles(person), old={...person,world:before}, at={position:new Float32Array(3),rotation:new Float32Array(4)}, found=new Map();
  const inside=(item,p)=>{ const local=rotate(conjugate([...at.rotation]),sub(p,[...at.position])); return Math.min(...item.shape.size.map((v,k)=>v/2-Math.abs(local[k]))); };
  for (const item of joints?scene.objects.filter(o=>o.shape.type==='box'):[]) for (let f=first;f<end;f++) {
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
const shelf='ruyi.motionDrags', shelved=20;
const read=storage=>{ try { const all=JSON.parse(storage.getItem(shelf) || '{}'); return all && typeof all==='object' && !Array.isArray(all)?all:{}; } catch { return {}; } };
export function savedDrags(sha256,frames,storage=globalThis.localStorage) {
  const rows=read(storage)[sha256]?.drags;
  const sound=d=>parts.includes(d?.part) && whole(d.frame,0,frames-1) && whole(d.reach,1,longestReach) && place(d.position) && place(d.from);
  return Array.isArray(rows) && rows.length<=longestList && rows.every(sound)?rows.map(({part,frame,reach,position,from})=>({part,frame,reach,position,from})):[];
}
export function saveDrags(sha256,drags,storage=globalThis.localStorage) {
  try {
    const all=read(storage);
    delete all[sha256];
    if (drags.length) all[sha256]={at:Date.now(),drags};
    const names=Object.keys(all).sort((a,b)=>(all[b].at||0)-(all[a].at||0)).slice(0,shelved);
    storage.setItem(shelf,JSON.stringify(Object.fromEntries(names.map(n=>[n,all[n]]))));
  } catch { /* a browser without a memory: the list lives as long as the page */ }
}
