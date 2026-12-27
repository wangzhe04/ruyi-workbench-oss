// Which picture stands for a motion: the moment that is most unlike standing, seen from the side where the limbs are widest
// apart, and what stands behind it in a pale tone. A walk and a run keep their last two steps, sitting and bending keep the
// pose they started from, everything else keeps an after-image of the limb that was moving. No DOM, no WebGL.
import { samplePose, sampleThing, jointAt, present } from './motion-stage-data.js';
import { headingOf } from './motion-stage-body.js';
import { hidden } from './motion-stage-scene.js';
import { conjugate, fitDistance, orbitEye, rotate, sub } from './motion-stage-math.js';

// The four views a cover is taken from, as turns away from the front.
export const coverSides=Object.freeze([-.5,.5,-1.02,1.02]);
const tips=['handR','handL','toeR','toeL','head'];
const limbOfTip={handR:'armR',handL:'armL',toeR:'legR',toeL:'legL',head:'head'};

function keyJoints(roles) {
  const out={head:roles.head ?? roles.chest};
  for (const side of ['R','L']) {
    const r=roles[side];
    Object.assign(out,{['arm'+side]:r.arm,['fore'+side]:r.fore,['hand'+side]:r.handEnd ?? r.hand,['shin'+side]:r.shin,['toe'+side]:r.toe ?? r.foot});
  }
  return out;
}

// The key places of this character when it stands with hanging arms: metres from the ground under the hips, facing +Z.
function standing(figure) {
  const {roles,P,s}=figure.recipe, ground=P[roles.L.foot*3+1]-.071*s, at=i=>[P[i*3],P[i*3+1]-ground,P[i*3+2]];
  const span=(a,b)=>Math.hypot(P[a*3]-P[b*3],P[a*3+1]-P[b*3+1],P[a*3+2]-P[b*3+2]), out={};
  for (const [key,i] of Object.entries(keyJoints(roles))) out[key]=at(i);
  for (const [side,sign] of [['L',1],['R',-1]]) {
    const r=roles[side], shoulder=out['arm'+side], elbow=[shoulder[0]+sign*.045*s,shoulder[1]-span(r.arm,r.fore),shoulder[2]];
    out['fore'+side]=elbow;
    out['hand'+side]=[elbow[0],elbow[1]-span(r.fore,r.hand)-(r.handEnd===undefined?0:span(r.hand,r.handEnd)),elbow[2]];
  }
  return out;
}

// The same places of one pose: from the ground under the hips, turned so that the figure faces +Z.
function placed(person,pose,ground) {
  const {roles}=person, heading=headingOf(roles,pose), c=Math.cos(-heading), s=Math.sin(-heading), h=roles.hips*3, out={};
  for (const [key,i] of Object.entries(keyJoints(roles))) {
    const x=pose[i*3]-pose[h], z=pose[i*3+2]-pose[h+2];
    out[key]=[x*c+z*s,pose[i*3+1]-ground,z*c-x*s];
  }
  return out;
}

const gap=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2]);

// How unlike standing one pose is. Both feet off the ground count extra.
function unlike(pose,rest,size) {
  let score=0;
  for (const key in rest) score+=Math.min(1.1,gap(pose[key],rest[key])/size)**1.5;
  return score+14*Math.max(0,Math.min(pose.toeR[1],pose.toeL[1])/size-.09);
}

// One figure through its take. `first` is the first frame it is there.
function trackOf(p,scene) {
  const joints=keyJoints(p.roles), at=(joint,f)=>jointAt(p.person,scene.frames,f,joint,[0,0,0]), hips=f=>at(p.hips,f);
  return {p,joints,at,hips,size:p.figure.size,first:p.person.shown?.[0] ?? 0,flat:f=>{ const h=hips(f); return [h[0],0,h[2]]; },
    head:f=>at(joints.head,f)[1], toes:f=>Math.min(at(joints.toeR,f)[1],at(joints.toeL,f)[1])};
}

// The height somebody stands on at this moment. Who is on stairs or on a platform is well above the lowest place of the scene
// for longer than a jump takes.
function groundUnder(track,take,frame) {
  const {frames,fps}=take.scene, reach=Math.round(fps*.6), step=Math.max(1,reach>>3), all=[...Object.values(track.joints),track.p.hips];
  let low=Infinity;
  for (let g=Math.max(track.first,frame-reach);g<=Math.min(frames-1,frame+reach);g+=step) for (const j of all) low=Math.min(low,track.at(j,g)[1]);
  return low-take.ground>.3*track.size?low-.03*track.size:take.ground;
}

// The latest frame before `frame` at which `where` was at least this far from where it is at `frame`.
function before(where,frame,far,from=0) {
  const here=where(frame);
  for (let g=frame-1;g>=from;g--) if (gap(where(g),here)>=far) return g;
  return -1;
}

// The most telling moment of all people together, and the one of them who shows the most then.
function coverMoment(take,tracks) {
  const {scene}=take, {frames}=scene, rest=tracks.map(t=>standing(t.p.figure)), known=new Map();
  const rowAt=f=>{
    if (!known.has(f)) known.set(f,tracks.map((t,i)=>{
      if (!present(t.p.person,f)) return null;
      const pose=placed(t.p,samplePose(t.p.person,frames,f),groundUnder(t,take,f));
      return {pose,score:unlike(pose,rest[i],t.size)};
    }));
    return known.get(f);
  };
  const pick=list=>{
    let frame=0, best=-1, last=null;
    for (const f of list) {
      let score=0, moved=0;
      const now=rowAt(f);
      now.forEach((row,i)=>{
        if (!row) return;
        score+=row.score;
        if (last?.[i]) for (const key in row.pose) moved+=gap(row.pose[key],last[i].pose[key])/tracks[i].size;
        else moved+=1;
      });
      // A pose that is held for a moment says more than one passed through.
      if (moved<.05) score*=1.25;
      last=now;
      if (score>best*1.004) { best=score; frame=f; }
    }
    return frame;
  };
  const candidates=[];
  for (let i=0;i<=48;i++) candidates.push(Math.min(frames-1,Math.round((frames-1)*(.06+.88*i/48))));
  let frame=pick(candidates), who=0;
  // Two who do the same differ by a rounding: the first one stays unless another shows clearly more.
  rowAt(frame).forEach((row,i,all)=>{ if (row && !(row.score<=1.05*all[who]?.score)) who=i; });
  const track=tracks[who];
  let travels=false;
  for (let f=track.first+1;f<frames && !travels;f++) travels=gap(track.flat(f),track.flat(track.first))>1.2*track.size;
  // A walk is shown where there are two steps to show behind it.
  const walked=travels?candidates.filter(f=>present(track.p.person,f) && before(track.flat,f,1.1*track.size,track.first)>=0):[];
  if (walked.length) frame=pick(walked);
  return {track,frame,travels,still:rest[who],now:rowAt(frame)[who]?.pose ?? placed(track.p,samplePose(track.p.person,frames,frame),take.ground)};
}

// The side where the limbs are widest apart and nothing is in the way.
function coverSide(take,tracks,{track,frame,still,now},after) {
  const {p,size}=track, heading=headingOf(p.roles,samplePose(p.person,take.scene.frames,frame)), keys=Object.keys(now), here=track.hips(frame);
  // A whole pale figure of the same place: how far it stands off, on average over its limbs.
  const off=after?.whole?after.frames.map(e=>keys.reduce((sum,k)=>sum.map((v,i)=>v+(track.at(track.joints[k],e.frame)[i]-track.at(track.joints[k],frame)[i])/keys.length),[0,0,0])):[];
  let yaw=coverSides[0], widest=-Infinity;
  for (const turn of coverSides) {
    const across=q=>[q[0]*Math.cos(turn)-q[2]*Math.sin(turn),q[1]], seen=keys.map(k=>across(now[k]));
    let score=0;
    keys.forEach((k,i)=>{ const q=across(still[k]); score+=Math.hypot(seen[i][0]-q[0],seen[i][1]-q[1]); });
    for (let a=0;a<seen.length;a++) for (let b=a+1;b<seen.length;b++) score+=.055*Math.hypot(seen[a][0]-seen[b][0],seen[a][1]-seen[b][1]);
    // Of two sides that show as much, the one nearer to the front.
    score*=(turn>0?.985:1)*(Math.abs(turn)>1?.97:1);
    if (take.things.length) score*=1-.6*hidden(take,heading+turn,.14,5);
    // A raised forearm that lies across the head from here hides both.
    if (p.roles.head!==undefined) for (const side of ['R','L']) if (now['hand'+side][1]>now['arm'+side][1])
      score*=1-.35*Math.max(0,1-fromLine(across(now.head),across(now['fore'+side]),across(now['hand'+side]))/(.3*size));
    // Somebody else in the line of sight: in front of this figure, or hidden behind it.
    for (const other of tracks) {
      if (other===track || !present(other.p.person,frame)) continue;
      const to=sub(other.hips(frame),here), y=heading+turn, near=to[0]*Math.sin(y)+to[2]*Math.cos(y), aside=Math.abs(to[0]*Math.cos(y)-to[2]*Math.sin(y));
      score*=1-(near>0?.7:.35)*Math.max(0,1-aside/(.8*size));
    }
    // In front of the figure it would lie over it like a veil.
    for (const d of off) score*=1-.25*Math.max(0,Math.min(1,(d[0]*Math.sin(heading+turn)+d[2]*Math.cos(heading+turn))/(.08*size)));
    if (score>widest) { widest=score; yaw=turn; }
  }
  return heading+yaw;
}

// How far a point is from the line between two others, on the picture.
function fromLine(p,a,b) {
  const d=[b[0]-a[0],b[1]-a[1]], u=Math.max(0,Math.min(1,((p[0]-a[0])*d[0]+(p[1]-a[1])*d[1])/Math.max(1e-6,d[0]**2+d[1]**2)));
  return Math.hypot(a[0]+d[0]*u-p[0],a[1]+d[1]*u-p[1]);
}

// What this figure did just before.
function coverPast({track,frame,travels},fps) {
  const {first,size,flat,hips,head,toes,joints}=track, none={earlier:[],after:null};
  // The picture has to hold everything behind the figure, so what was farther away is left out: a cut, a fall from high up.
  const reached=g=>gap(hips(g),hips(frame))<2.2*size;

  // Sitting and bending: the head is well below where it was, above the feet as well as in the room (that is not so on stairs).
  // Behind it stands the start of the clip, or, after a walk, the most upright moment of the last steps.
  let close=frame, upright=frame;
  while (close>first && gap(flat(close-1),flat(frame))<.9*size) close--;
  for (let g=close;g<frame;g++) if (head(g)>head(upright)) upright=g;
  const sank=g=>Math.min(head(g)-head(frame),head(g)-toes(g)-head(frame)+toes(frame))>.3*size;
  const stood=(close===first?[first,upright]:[upright]).find(g=>sank(g) && reached(g));
  if (stood!==undefined) return {...none,earlier:[{frame:stood,strength:.75}]};

  if (travels) {
    const earlier=[];
    for (const [far,strength] of [[.62,.8],[1.24,.5]]) {
      let g=before(flat,frame,far*size,first);
      if (g<0 && gap(flat(first),flat(frame))>.8*far*size) g=first;
      if (g>=0 && reached(g)) earlier.push({frame:g,strength});
    }
    if (earlier.length) return {...none,earlier};
  }
  // The limb that went the longest way just before this moment.
  const from=Math.max(first,frame-Math.round(fps*1.2)), recent=Math.max(from,frame-Math.round(fps*.65));
  let tip='', longest=.15*size;
  for (const key of tips) {
    let way=0, was=track.at(joints[key],recent);
    for (let g=recent+1;g<=frame;g++) { const at=track.at(joints[key],g); way+=gap(at,was); was=at; }
    if (way>longest) { longest=way; tip=key; }
  }
  if (!tip) return none;
  const where=f=>track.at(joints[tip],f), list=[];
  // Stronger than a whole figure: a limb is a small, thin thing on a picture of this size.
  for (const [far,strength] of [[.2,1],[.42,.7]]) {
    const g=before(where,frame,far*size,from);
    if (g>=0 && reached(g) && !list.some(e=>e.frame===g)) list.push({frame:g,strength});
  }
  if (!list.length) return none;
  // When the figure went up, down or along with it, or turned or bent, a limb alone would hang in the air.
  const roles=track.p.roles, root=tip==='head'?roles.neck ?? roles.chest:roles[tip.slice(-1)][tip.startsWith('hand')?'arm':'thigh'], rootAt=f=>track.at(root,f);
  const whole=list.some(e=>gap(hips(e.frame),hips(frame))>.2*size || gap(rootAt(e.frame),rootAt(frame))>.12*size);
  if (whole) list.forEach(e=>{ e.strength*=.8; });
  return {...none,after:{limb:limbOfTip[tip],whole,frames:list}};
}

// `frame` and `yaw` say what is shown from where, `who` whom it is about. `earlier` are whole pale figures behind it, `after`
// one limb of it (or all of it) a moment before. Every past moment says in its own `who` whose pale figure it has.
export function coverPlan(take) {
  const {scene}=take, tracks=take.people.filter(p=>p.figure).map(p=>trackOf(p,scene));
  // A figure without two arms and legs is drawn with its bones: a little before the middle, as most takes are in full motion there.
  if (!tracks.length) {
    const yaw=take.things.length && hidden(take,take.heading+.62,.3,6)>hidden(take,take.heading-.62,.3,6)+.05?-.62:.62;
    return {who:0,frame:Math.round((scene.frames-1)*.42),yaw:take.heading+yaw,earlier:[],after:null};
  }
  const moment=coverMoment(take,tracks), {track,frame}=moment, {earlier,after}=coverPast(moment,scene.fps);
  // Of the others only who moved, and not far: whoever stood still would get a pale rim, whoever came from afar makes everybody small.
  const beside=(t,g)=>{
    if (!present(t.p.person,frame) || !present(t.p.person,g)) return false;
    const way=gap(t.hips(g),t.hips(frame));
    return way<1.5*t.size && Math.max(way,gap(t.at(t.joints.head,g),t.at(t.joints.head,frame)))>.2*t.size;
  };
  const withWho=(e,all)=>({...e,who:tracks.filter(t=>t===track || all && beside(t,e.frame)).map(t=>take.people.indexOf(t.p))});
  return {who:take.people.indexOf(track.p),frame,yaw:coverSide(take,tracks,moment,after),earlier:earlier.map(e=>withWho(e,true)),
    after:after && {...after,frames:after.frames.map(e=>withWho(e,after.whole))}};
}

// Half the size of a thing and the middle of it, in its own axes.
function boxOf({type,size,points}) {
  if (type!=='points') return {half:type==='box'?size.map(v=>v/2):type==='sphere'?[size[0],size[0],size[0]]:[size[0],size[1]/2,size[0]],middle:[0,0,0]};
  const low=[Infinity,Infinity,Infinity], high=[-Infinity,-Infinity,-Infinity];
  points.forEach((v,i)=>{ low[i%3]=Math.min(low[i%3],v); high[i%3]=Math.max(high[i%3],v); });
  return {half:low.map((v,k)=>(high[k]-v)/2),middle:low.map((v,k)=>(high[k]+v)/2)};
}

// The corners of what a hand holds: something that moves, is at a hand and not much larger than a person.
function heldCorners(take,frame,size) {
  const {scene}=take, hands=take.people.filter(p=>p.roles && present(p.person,frame))
    .flatMap(p=>['L','R'].map(k=>jointAt(p.person,scene.frames,frame,p.roles[k].handEnd ?? p.roles[k].hand,[0,0,0]))), out=[];
  for (const {item} of take.things) {
    if (item.still || !present(item,frame)) continue;
    const {half,middle}=boxOf(item.shape), at=sampleThing(item,scene.frames,frame,{position:[0,0,0],rotation:[0,0,0,1]});
    if (2*Math.hypot(...half)>2.5*size) continue;
    const holds=hand=>{ const q=rotate(conjugate(at.rotation),sub(hand,at.position)); return Math.hypot(...q.map((v,k)=>Math.max(0,Math.abs(v-middle[k])-half[k])))<.2*size; };
    if (!hands.some(holds)) continue;
    for (let n=0;n<8;n++) out.push(rotate(at.rotation,half.map((h,k)=>middle[k]+(n>>k&1?h:-h))).map((v,k)=>v+at.position[k]));
  }
  return out;
}

// Where the camera of a cover stands, so that everybody of the chosen moment and everything behind them is inside of the picture.
export function coverView(take,plan,{lens,aspect,pitch}) {
  const {scene}=take, points=[], least=[Infinity,Infinity], most=[-Infinity,-Infinity];
  const add=(p,frame,joints=null)=>{
    if (!present(p.person,frame)) return;
    const pose=samplePose(p.person,scene.frames,frame);
    for (const i of joints || p.person.joints.keys()) points.push([pose[i*3],pose[i*3+1],pose[i*3+2]]);
  };
  for (const p of take.people) add(p,plan.frame);
  for (const q of points) [0,2].forEach((axis,k)=>{ least[k]=Math.min(least[k],q[axis]); most[k]=Math.max(most[k],q[axis]); });
  const size=Math.max(...take.people.map(p=>p.figure?p.figure.size:1));
  // The floor belongs to the picture, unless everybody is far above it.
  const ground=Math.max(take.ground,Math.min(...points.map(q=>q[1]))-.6*size);
  for (const past of plan.earlier) for (const i of past.who) add(take.people[i],past.frame);
  // Of a single limb only its end matters for the framing.
  for (const past of plan.after?.frames || []) for (const i of past.who) {
    const p=take.people[i], key=Object.keys(limbOfTip).find(k=>limbOfTip[k]===plan.after.limb);
    add(p,past.frame,plan.after.whole?null:[keyJoints(p.roles)[key]]);
  }
  points.push(...heldCorners(take,plan.frame,size));

  const right=[Math.cos(plan.yaw),0,-Math.sin(plan.yaw)], along=points.map(q=>q[0]*right[0]+q[2]*right[2]);
  const low=Math.min(...along), high=Math.max(...along), top=Math.max(...points.map(q=>q[1]))+.14*size-ground;
  // The middle of what is seen, on the line through the figures of the chosen moment.
  const middle=[0,1].map(k=>(least[k]+most[k])/2), shift=(low+high)/2-(middle[0]*right[0]+middle[1]*right[2]);
  const target=[middle[0]+right[0]*shift,ground+top/2,middle[1]+right[2]*shift];
  // What stands nearer to the eye than the middle looks larger, and lower because the eye looks down: it needs more room than its own size.
  const half=Math.tan(lens*Math.PI/360), ahead=[Math.sin(plan.yaw),Math.cos(plan.yaw)], c=Math.cos(pitch), s=Math.sin(pitch);
  let distance=fitDistance({tall:Math.max(top/2+.04*size,.9*size),wide:(high-low)/2+.2*size},lens,aspect,pitch);
  for (const q of points) {
    const [x,y,z]=sub(q,target), out=x*ahead[0]+z*ahead[1], aside=x*right[0]+z*right[2], near=out*c+y*s, up=y*c-out*s;
    distance=Math.max(distance,near+(Math.abs(aside)+.14*size)/(half*aspect),near+(Math.abs(up)+.12*size)/half);
  }
  return {target,distance,eye:orbitEye({target,yaw:plan.yaw,pitch,distance}),middle:[middle[0],ground,middle[1]],size};
}
