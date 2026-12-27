// Which picture stands for a motion: the moment that is most unlike standing, seen from the side where the limbs are widest
// apart, and what stands behind it in a pale tone. A walk and a run keep their last two steps, sitting and bending keep the
// pose they started from, everything else keeps an after-image of the limb that was moving. No DOM, no WebGL.
import { samplePose, jointAt, present } from './motion-stage-data.js';
import { headingOf } from './motion-stage-body.js';
import { hidden } from './motion-stage-scene.js';
import { fitDistance, orbitEye } from './motion-stage-math.js';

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

// The latest frame before `frame` at which `where` was at least this far from where it is at `frame`.
function before(where,frame,far,from=0) {
  const here=where(frame);
  for (let g=frame-1;g>=from;g--) if (gap(where(g),here)>=far) return g;
  return -1;
}

export function coverPlan(take) {
  const {scene}=take, {frames,fps}=scene, people=take.people.filter(p=>p.figure);
  const person=people[0];
  // A figure without two arms and legs is drawn with its bones: a little before the middle, as most takes are in full motion there.
  if (!person) {
    const yaw=take.things.length && hidden(take,take.heading+.62,.3,6)>hidden(take,take.heading-.62,.3,6)+.05?-.62:.62;
    return {frame:Math.round((frames-1)*.42),yaw:take.heading+yaw,earlier:[],after:null};
  }
  const size=person.figure.size, rest=people.map(p=>standing(p.figure)), buffer=new Map();
  const poseAt=(p,f)=>{ if (!buffer.has(p)) buffer.set(p,new Float32Array(p.person.count*3)); return samplePose(p.person,frames,f,buffer.get(p)); };
  const hipsAt=f=>jointAt(person.person,frames,f,person.hips,[0,0,0]);
  const ground=hipsAt(0), flat=f=>{ const at=hipsAt(f); return [at[0],ground[1],at[2]]; };
  let travels=false;
  for (let f=1;f<frames && !travels;f++) travels=gap(flat(f),flat(0))>1.2*size;
  // A walk is shown where there are two steps to show behind it.
  const candidates=[];
  for (let i=0;i<=48;i++) candidates.push(Math.min(frames-1,Math.round((frames-1)*(.06+.88*i/48))));
  const walked=travels?candidates.filter(f=>before(flat,f,1.1*size)>=0):[];
  let frame=0, best=-1, last=null;
  for (const f of walked.length?walked:candidates) {
    let score=0, moved=0;
    const now=people.map(p=>present(p.person,f)?placed(p,poseAt(p,f),take.ground):null);
    now.forEach((pose,i)=>{
      if (!pose) return;
      score+=unlike(pose,rest[i],people[i].figure.size);
      if (last?.[i]) for (const key in pose) moved+=gap(pose[key],last[i][key])/people[i].figure.size;
      else moved+=1;
    });
    // A pose that is held for a moment says more than one passed through.
    if (moved<.05) score*=1.25;
    last=now;
    if (score>best*1.004) { best=score; frame=f; }
  }

  const shown=people.findIndex(p=>present(p.person,frame)), main=people[Math.max(0,shown)], still=rest[Math.max(0,shown)];
  const pose=poseAt(main,frame), heading=headingOf(main.roles,pose), now=placed(main,pose,take.ground), keys=Object.keys(now);
  let yaw=coverSides[0], widest=-Infinity;
  for (const turn of coverSides) {
    const across=p=>[p[0]*Math.cos(turn)-p[2]*Math.sin(turn),p[1]], seen=keys.map(k=>across(now[k]));
    let score=0;
    keys.forEach((k,i)=>{ const q=across(still[k]); score+=Math.hypot(seen[i][0]-q[0],seen[i][1]-q[1]); });
    for (let a=0;a<seen.length;a++) for (let b=a+1;b<seen.length;b++) score+=.055*Math.hypot(seen[a][0]-seen[b][0],seen[a][1]-seen[b][1]);
    // Of two sides that show as much, the one nearer to the front.
    score*=(turn>0?.985:1)*(Math.abs(turn)>1?.97:1);
    if (take.things.length) score*=1-.6*hidden(take,heading+turn,.14,5);
    if (score>widest) { widest=score; yaw=turn; }
  }
  const plan={frame,yaw:heading+yaw,earlier:[],after:null};

  // Sitting and bending: the head is well below where it was at the start.
  const headAt=f=>jointAt(person.person,frames,f,person.roles.head ?? person.roles.chest,[0,0,0]);
  const sank=headAt(0)[1]-headAt(frame)[1];
  if (sank>.3*size) { plan.earlier=[{frame:0,strength:.75}]; return plan; }
  if (travels) {
    for (const [far,strength] of [[.62,.8],[1.24,.5]]) {
      let g=before(flat,frame,far*size);
      if (g<0 && gap(flat(0),flat(frame))>.8*far*size) g=0;
      if (g>=0) plan.earlier.push({frame:g,strength});
    }
    if (plan.earlier.length) return plan;
  }
  // The limb that went the longest way just before this moment.
  const from=Math.max(0,frame-Math.round(fps*1.2)), recent=Math.max(from,frame-Math.round(fps*.65)), joints=keyJoints(person.roles);
  let tip='', longest=.15*size;
  for (const key of tips) {
    let way=0, was=jointAt(person.person,frames,recent,joints[key],[0,0,0]);
    for (let g=recent+1;g<=frame;g++) { const at=jointAt(person.person,frames,g,joints[key],[0,0,0]); way+=gap(at,was); was=at; }
    if (way>longest) { longest=way; tip=key; }
  }
  if (!tip) return plan;
  const where=f=>jointAt(person.person,frames,f,joints[tip],[0,0,0]), list=[];
  // Stronger than a whole figure: a limb is a small, thin thing on a picture of this size.
  for (const [far,strength] of [[.2,1],[.42,.7]]) {
    const g=before(where,frame,far*size,from);
    if (g>=0 && !list.some(e=>e.frame===g)) list.push({frame:g,strength});
  }
  // When the whole figure went up, down or along with it, a limb alone would hang in the air.
  if (list.length) plan.after={limb:limbOfTip[tip],whole:list.some(e=>gap(hipsAt(e.frame),hipsAt(frame))>.2*size),frames:list};
  return plan;
}

// Where the camera of a cover stands, so that everybody of the chosen moment and everything behind them is inside of the picture.
export function coverView(take,plan,{lens,aspect,pitch}) {
  const {scene}=take, points=[], least=[Infinity,Infinity], most=[-Infinity,-Infinity];
  const add=(frame,joints=null)=>take.people.forEach(p=>{
    if (!present(p.person,frame)) return;
    const pose=samplePose(p.person,scene.frames,frame);
    for (let i=0;i<p.person.count;i++) if (!joints || joints(p,i)) points.push([pose[i*3],pose[i*3+1],pose[i*3+2]]);
  });
  add(plan.frame);
  for (const q of points) [0,2].forEach((axis,k)=>{ least[k]=Math.min(least[k],q[axis]); most[k]=Math.max(most[k],q[axis]); });
  for (const past of plan.earlier) add(past.frame);
  // Only the ends of a single limb matter for the framing.
  for (const past of plan.after?.frames || []) add(past.frame,plan.after.whole?null
    :(p,i)=>p.roles && (i===p.roles.L.hand || i===p.roles.R.hand || i===p.roles.L.toe || i===p.roles.R.toe));

  const size=Math.max(...take.people.map(p=>p.figure?p.figure.size:1));
  const right=[Math.cos(plan.yaw),0,-Math.sin(plan.yaw)], along=points.map(q=>q[0]*right[0]+q[2]*right[2]);
  const low=Math.min(...along), high=Math.max(...along), top=Math.max(...points.map(q=>q[1]))+.14*size-take.ground;
  // The middle of what is seen, on the line through the figures of the chosen moment.
  const middle=[0,1].map(k=>(least[k]+most[k])/2), shift=(low+high)/2-(middle[0]*right[0]+middle[1]*right[2]);
  const target=[middle[0]+right[0]*shift,take.ground+top/2,middle[1]+right[2]*shift];
  // What stands nearer to the eye than the middle looks larger, so it needs more room than its own size.
  const half=Math.tan(lens*Math.PI/360), ahead=[Math.sin(plan.yaw),Math.cos(plan.yaw)];
  let distance=fitDistance({tall:Math.max(top/2+.04*size,.9*size),wide:(high-low)/2+.2*size},lens,aspect,pitch);
  for (const q of points) {
    const near=(q[0]-target[0])*ahead[0]+(q[2]-target[2])*ahead[1], aside=(q[0]-target[0])*right[0]+(q[2]-target[2])*right[2];
    distance=Math.max(distance,near+(Math.abs(aside)+.14*size)/(half*aspect),near+(Math.abs(q[1]-target[1])+.12*size)/half);
  }
  return {target,distance,eye:orbitEye({target,yaw:plan.yaw,pitch,distance}),middle:[middle[0],take.ground,middle[1]],size};
}
