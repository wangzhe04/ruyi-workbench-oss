// Dragging a motion on its page: what the page computes by itself. The motion comes from the engine (13cb); here is only what is shown of
// it, how far a pointer moves a hand, the list of drags, and the words of a check. No DOM.
import { parseView, viewSchema, sampleThing, jointAt, plainName } from './motion-stage-data.js';
import { rolesOf } from './motion-stage-body.js';
import { clamp, madd, sub, rotate, conjugate } from './motion-stage-math.js';

// The helper advertises the subset supported by the current engine and take. Bounds match 13cb-motion-drag.
const shoulder={raiseDegrees:[-15,35],forwardDegrees:[-25,30]}, swivel={swivelDegrees:[-120,120]};
export const angleLimits={
  head:{yawDegrees:[-80,80],pitchDegrees:[-60,60]}, chest:{leanDegrees:[-40,80],sideDegrees:[-45,45],twistDegrees:[-60,60]},
  'left-shoulder':shoulder,'right-shoulder':shoulder,'left-elbow':swivel,'right-elbow':swivel,'left-knee':swivel,'right-knee':swivel
};
export const parts=['left-hand','right-hand','hips','left-foot','right-foot','body',...Object.keys(angleLimits)];
export const scopes=['local','onward','whole','until'];
export const longestReach=120, longestList=24;
// Normalised time runs left to right on both sides. Y is influence, independent of a channel's sign.
export const defaultBezier=()=>({in:[1/3,0,2/3,1],out:[1/3,1,2/3,0]});
export function validBezier(shape) {
  return !!shape && typeof shape==='object' && !Array.isArray(shape) && Object.keys(shape).length===2 &&
    ['in','out'].every(side=>{
      const p=shape[side];
      return Object.hasOwn(shape,side) && Array.isArray(p) && p.length===4 && p[0]<=p[2] &&
        [0,1,2,3].every(i=>Number.isFinite(p[i]) && p[i]>=0 && p[i]<=1);
    });
}
export function weightAt({frame,scope,reach,bezier},at) {
  if (at===frame || scope==='whole' || scope==='onward' && at>frame || scope==='until' && at<frame) return 1;
  const distance=Math.abs(at-frame)/reach;
  if (distance>=1) return 0;
  if (!bezier) return 1-distance*distance*(3-2*distance);
  const incoming=at<frame, x=incoming?1-distance:distance;
  const [x1,y1,x2,y2]=incoming?bezier.in:bezier.out;
  // Monotone X permits vertical handles at either end, including zero endpoint derivatives.
  let lo=0, hi=1;
  for (let i=0;i<32;i++) {
    const t=(lo+hi)/2, s=1-t;
    if (t*(3*s*(s*x1+t*x2)+t*t)<x) lo=t; else hi=t;
  }
  const t=(lo+hi)/2, s=1-t;
  return (incoming?t*t*t:s*s*s)+3*t*s*(s*y1+t*y2);
}
const whole=(n,lo,hi)=>Number.isSafeInteger(n) && n>=lo && n<=hi;
const place=p=>Array.isArray(p) && p.length===3 && p.every(v=>Number.isFinite(v) && Math.abs(v)<1000);

// The joint behind each handle, or null for a skeleton without arms and legs.
export function handles(person) {
  const roles=rolesOf(person);
  if (!roles) return null;
  const {L,R,hips,head,chest}=roles;
  return {'left-hand':L.hand,'right-hand':R.hand,hips,'left-foot':L.foot,'right-foot':R.foot,body:hips,
    ...(head===undefined?{}:{head}),chest,'left-shoulder':L.arm,'right-shoulder':R.arm,'left-elbow':L.fore,'right-elbow':R.fore,
    'left-knee':L.shin,'right-knee':R.shin};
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

// A one-sided change has just one fade. The other side stays at full strength up to the edge of the take.
function spanOf({frame,reach,scope},last) {
  return [scope==='whole' || scope==='until'?0:Math.max(0,frame-reach),
    scope==='whole' || scope==='onward'?last:Math.min(last,frame+reach)];
}
const handHolders={
  __proto__:null,
  'left-hand':['chest','left-shoulder','left-elbow'],
  'right-hand':['chest','right-shoulder','right-elbow']
};

// What a hand or the body holds goes with its holder in the new version. Where, only the engine knows. While a drag moves the holder, the thing
// is not shown at its old place and not looked at by `through`. Returns what to say about it: which thing, and the part that takes it along.
export function carried(scene,drags) {
  const out=[];
  for (const {name,held} of scene.things) {
    const by=drags.find(d=>{
      // Holds end just before endFrame. At the outer edge of a fade the pose has its original value.
      const [first,stop]=spanOf(d,scene.frames), part=d.part;
      return held.some(([joint,from,end])=>end>first && from<stop &&
        (part==='hips' || part==='body' || part===joint || handHolders[joint]?.includes(part)));
    });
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
  const reachOf=n=>clamp(Math.round(n),1,longestReach);
  // Swivel is an absolute angle. Explicitly choosing the neutral plane can be an edit in its own right.
  const moved=d=>d.angles?Object.values(d.angles).some(v=>v!==0) || d.swivelSet===true:
    Math.hypot(...sub(d.position,d.from))>.002;
  return {
    rows, moved, revisions:loaded.get(rows) || new Map(),
    add(part,frame,from,reach,scope='local') {
      const existing=rows.find(d=>d.part===part && d.frame===frame);
      if (existing) return existing;
      if (rows.length>=longestList || !parts.includes(part) || !scopes.includes(scope)) return null;
      const drag={id:number(),part,frame,reach:reachOf(reach),scope,from:[...from],position:[...from]};
      if (angleLimits[part]) drag.angles=Object.fromEntries(Object.keys(angleLimits[part]).map(k=>[k,0]));
      rows.push(drag);
      return drag;
    },
    undo:()=>rows.pop(),
    widen(drag,reach) { drag.reach=reachOf(reach); },
    span:drag=>spanOf(drag,frames-1),
    wire:()=>rows.filter(moved).map(({part,frame,reach,scope='local',angles,position,bezier})=>({
      ...(bezier && scope!=='whole'?{bezier:structuredClone(bezier)}:{}),
      part,frame,reach,...(scope==='local'?{}:{scope}),...(angles?{angles:{...angles}}:{position:position.map(v=>Math.round(v*1e5)/1e5)})
    }))
  };
}

// Retiming a positional edit carries its displacement over to the original pose at the
// destination. A linked wrist/ankle travels with the guide. Validate both before writing either.
export function editKey(list,drag,action,at,frames,base) {
  const {rows}=list;
  if (!rows.includes(drag) || !['move','duplicate','remove'].includes(action)) return {error:'key.missing'};
  const end=rows.find(d=>d.id===drag.followId && d.part===follows[drag.part] && d.frame===drag.frame);
  const group=end?[drag,end]:[drag], copy=action==='duplicate';
  const detach=()=>{ for (const d of rows) if (d.followId===drag.id) delete d.followId; };
  if (action==='remove') {
    detach();
    for (const d of group) rows.splice(rows.indexOf(d),1);
    return {selected:null};
  }
  if (!whole(at,0,frames-1)) return {error:'key.invalid'};
  if (!copy && drag.frame===at) return {selected:drag,unchanged:true};
  if (group.some(d=>rows.some(r=>r.part===d.part && r.frame===at))) return {error:'key.occupied'};
  if (copy && rows.length+group.length>longestList) return {error:'full'};
  const edits=group.map(d=>{
    const from=Array.from(base(d.part,at));
    const position=from.map((v,i)=>v+(d.position[i]-d.from[i]));
    return {...structuredClone(d),id:copy?number():d.id,frame:at,from,position};
  });
  if (edits.some(d=>!place(d.from) || !place(d.position) || d.part==='hips' && d.position[1]<.15)) return {error:'key.bounds'};
  if (end) edits[0].followId=edits[1].id;
  if (copy) rows.push(...edits);
  else {
    detach();
    group.forEach((d,i)=>Object.assign(d,edits[i]));
  }
  return {selected:copy?edits[0]:drag};
}

// The curve graph edits an input to the solver. Displayed distances are in centimetres.
export function setCurveValue(list,drag,field,value,done) {
  const {rows}=list;
  if (!rows.includes(drag) || (field==='bezier'?value!==null && !validBezier(value):!Number.isFinite(value))) return false;
  const end=rows.find(d=>d.id===drag.followId && d.part===follows[drag.part] && d.frame===drag.frame);
  if (field==='bezier') {
    if (drag.scope==='whole' && value!==null) return false;
    for (const row of end?[drag,end]:[drag]) {
      if (value===null) delete row.bezier;
      else row.bezier=structuredClone(value);
    }
  } else if (field==='reach') {
    if (drag.scope==='whole') return false;
    list.widen(drag,value);
    if (end) list.widen(end,value);
  } else if (drag.angles) {
    const bounds=angleLimits[drag.part]?.[field];
    if (!Array.isArray(bounds)) return false;
    drag.angles[field]=clamp(value,...bounds);
    if (field==='swivelDegrees') drag.swivelSet=true;
  } else {
    const i=['x','y','z'].indexOf(field);
    if (i<0 || i===1 && drag.part==='body') return false;
    const next=clamp(drag.from[i]+value/100,i===1 && drag.part==='hips'?.15:-999,999);
    const by=next-drag.position[i];
    if (end && Math.abs(end.position[i]+by)>=1000) return false;
    if (end) end.position[i]+=by;
    drag.position[i]=next;
  }
  for (const d of rows) if (d.followId===drag.id) delete d.followId;
  if (done) {
    if (end && !list.moved(end)) { rows.splice(rows.indexOf(end),1); delete drag.followId; }
    if (!list.moved(drag)) rows.splice(rows.indexOf(drag),1);
  }
  return true;
}

// Only completed edits in this window belong to Undo.
export function editHistory(rows) {
  const past=[], future=[];
  let current=structuredClone(rows);
  function restore(from,to) {
    if (!from.length) return;
    to.push(current);
    current=from.pop();
    rows.splice(0,rows.length,...structuredClone(current));
  }
  return {
    get available() { return past.length>0; },
    get canRedo() { return future.length>0; },
    commit() {
      if (JSON.stringify(rows)===JSON.stringify(current)) return false;
      past.push(current);
      future.length=0;
      current=structuredClone(rows);
      return true;
    },
    undo:()=>restore(past,future),
    redo:()=>restore(future,past)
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
// Joints that are now inside a box of the take and were not before: the deepest place for each part and thing.
export function through(scene,before,first,end) {
  const [person]=scene.characters, joints=handles(person), old={...person,world:before}, at={position:new Float32Array(3),rotation:new Float32Array(4)}, found=new Map();
  const boxes=scene.objects.filter(o=>o.shape.type==='box' && !o.shown);
  if (!joints || !boxes.length) return [];
  // Sample a joint once per frame even when checking a whole take against many objects. Body shares the hips.
  const points=Object.entries(joints).filter(([part])=>part!=='body').map(([part,index])=>({part,index,now:[],was:[]}));
  const inside=(size,inverse,p)=>{
    const [x,y,z]=rotate(inverse,sub(p,at.position));
    return Math.min(size[0]/2-Math.abs(x),size[1]/2-Math.abs(y),size[2]/2-Math.abs(z));
  };
  for (let f=first;f<end;f++) {
    const changed=points.filter(({index,now,was})=>{
      jointAt(person,scene.frames,f,index,now);
      jointAt(old,scene.frames,f,index,was);
      return now[0]!==was[0] || now[1]!==was[1] || now[2]!==was[2];
    });
    if (!changed.length) continue;
    for (const item of boxes) {
      sampleThing(item,scene.frames,f,at);
      const inverse=conjugate(at.rotation), size=item.shape.size;
      for (const {part,now,was} of changed) {
        const deep=inside(size,inverse,now);
        if (deep<.01 || deep-Math.max(0,inside(size,inverse,was))<.01) continue;
        const key=part+' '+item.name;
        if (deep*100>(found.get(key)?.cm || 0)) found.set(key,{key:'through',part,thing:item.name,frame:f,cm:tenth(deep*100)});
      }
    }
  }
  return [...found.values()];
}

// ---- the list of a take stays in this browser until it is kept or taken back ------------------------------------------
// Remember the exact revisions this window read or wrote, separately from Undo.
const loaded=new WeakMap();
const fields=({id,part,frame,reach,position,from,scope='local',angles,swivelSet,followId,bezier})=>({
  ...(bezier?{bezier:structuredClone(bezier)}:{}),
  id,part,frame,reach,position:[...position],from:[...from],scope,...(angles?{angles:{...angles}}:{}),
  ...(swivelSet?{swivelSet:true}:{}),...(followId?{followId}:{})
});
// Links are editor metadata. If another window replaced the end point, keep both edits but unlink them.
const follows={'left-elbow':'left-hand','right-elbow':'right-hand','left-knee':'left-foot','right-knee':'right-foot'};
function linkedFields(rows) {
  const drags=rows.map(fields);
  for (const d of drags) if (d.followId && !drags.some(r=>r.id===d.followId && r.frame===d.frame && r.part===follows[d.part])) delete d.followId;
  return drags;
}
function soundAngles({part,angles,swivelSet}) {
  if (angles===undefined) return part!=='chest' && !swivelSet;
  const limits=angleLimits[part];
  if (!limits || !angles || typeof angles!=='object' || Array.isArray(angles) || !Object.keys(angles).length) return false;
  if (swivelSet && (swivelSet!==true || !limits.swivelDegrees)) return false;
  return Object.entries(angles).every(([k,v])=>Object.hasOwn(limits,k) && Number.isFinite(v) && v>=limits[k][0] && v<=limits[k][1]);
}
const shelf='ruyi.motionDrags', shelved=20;
const read=storage=>{ const raw=storage.getItem(shelf); try { const all=JSON.parse(raw || '{}'); return all && typeof all==='object' && !Array.isArray(all)?all:{}; } catch { return {}; } };
const stored=entry=>Array.isArray(entry?.drags)?entry.drags:[];
// The drags to go on with: those that are being kept, otherwise all.
export function savedDrags(scope,frames,storage=globalThis.localStorage) {
  const sound=d=>/^[a-f0-9]{16}$/.test(d?.id) && parts.includes(d.part) && whole(d.frame,0,frames-1) && whole(d.reach,1,longestReach) &&
    place(d.position) && place(d.from) && (d.scope===undefined || scopes.includes(d.scope)) && soundAngles(d) &&
    (d.bezier===undefined || validBezier(d.bezier));
  let all;
  try { all=read(storage); } catch { return {key:'',drags:[]}; }
  const rows=stored(all[scope]).filter(sound), last=rows.findLast(d=>/^[a-f0-9]{32}$/.test(d.key)), key=last?.key || '';
  const candidates=key?rows.filter(d=>d.key===key):rows;
  const selected=candidates.filter((d,i)=>i===candidates.findLastIndex(r=>r.part===d.part && r.frame===d.frame)).slice(-longestList);
  const drags=linkedFields(selected);
  loaded.set(drags,new Map([[scope,new Map(selected.map(d=>[d.id,d]))]]));
  return {key,drags};
}
export function saveDrags(scope,{rows,revisions,moved},key='',storage=globalThis.localStorage) {
  try {
    const all=read(storage), drags=stored(all[scope]), known=new Map(revisions.get(scope));
    const next=new Map(linkedFields(rows.filter(moved)).map(d=>[d.id,d])), append=new Map();
    // Resolve the hand/foot revision before saving its link. Append new rows in the original order of the edits.
    const ids=[...new Set([...known.keys(),...next.keys()])];
    const linked=id=>!!next.get(id)?.followId;
    for (const id of ids.sort((a,b)=>linked(a)-linked(b))) {
      const old=known.get(id), row=next.get(id), index=old?drags.findIndex(d=>d?.id===old.id):-1;
      const same=index>=0 && JSON.stringify(drags[index])===JSON.stringify(old);
      if (!row) {
        if (same) drags.splice(index,1);
        known.delete(id);
        continue;
      }
      if (row.followId) row.followId=known.get(row.followId).id;
      if (old && (old.key || '')===key && JSON.stringify(fields(old))===JSON.stringify({...row,id:old.id})) continue;
      // A competing edit gets its own revision and can be cleared independently.
      const idHere=same?old.id:old?number():id;
      const entry=structuredClone({...row,id:idHere,revision:number(),...(key?{key}:{})});
      if (same) drags[index]=entry; else append.set(id,entry);
      known.set(id,entry);
    }
    for (const id of next.keys()) if (append.has(id)) drags.push(append.get(id));
    delete all[scope];
    if (drags.length) all[scope]={at:Date.now(),drags};
    const names=Object.keys(all).sort((a,b)=>(all[b].at||0)-(all[a].at||0)).filter((n,i)=>i<shelved || stored(all[n]).some(d=>d?.key));
    storage.setItem(shelf,JSON.stringify(Object.fromEntries(names.map(n=>[n,all[n]]))));
    revisions.set(scope,known);
    return true;
  } catch { return false; }
}
