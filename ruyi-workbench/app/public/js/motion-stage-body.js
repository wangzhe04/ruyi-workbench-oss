// The figure of the 3D player. A motion only has joint positions, so this file finds out what each joint is, derives a
// turning frame for every limb, and grows one smooth body around a neutral pose with the bone lengths of that very
// character. The body is made once per set of proportions; each frame only needs new bone positions. No DOM, no WebGL.
import { add, sub, scale, madd, dot, cross, length, lerp, normal, reject, frameY, quatOfFrame, quatMul, conjugate, rotate,
  clamp, mix, smooth } from './motion-stage-math.js';
import { sameProportions } from './motion-stage-proportions.js';

// ---- which joint is what -----------------------------------------------------------------------------------------

const sides=['L','R'];
const fingers=['Thumb','Index','Middle','Ring','Pinky'];
const known={
  soma:side=>({clavicle:side+'Shoulder',arm:side+'Arm',fore:side+'ForeArm',hand:side+'Hand',thigh:side+'Leg',shin:side+'Shin',
    foot:side+'Foot',toe:side+'ToeBase',toeEnd:side+'ToeEnd',eye:side+'Eye'}),
  smpl:side=>({clavicle:side+'_collar',arm:side+'_shoulder',fore:side+'_elbow',hand:side+'_wrist',thigh:side+'_hip',shin:side+'_knee',
    foot:side+'_ankle',toe:side+'_foot'}),
  g1:side=>({arm:side+'_shoulder_roll_skel',fore:side+'_elbow_skel',hand:side+'_wrist_yaw_skel',handEnd:side+'_hand_roll_skel',
    thigh:side+'_hip_roll_skel',shin:side+'_knee_skel',foot:side+'_ankle_roll_skel',toe:side+'_toe_base'})
};
// Common names of game rigs, matched after case, dots and prefixes are taken away.
const loose={clavicle:/^(clavicle|collar|shoulder)$/,arm:/^(upperarm|arm|uparm)$/,fore:/^(lowerarm|forearm|elbow)$/,hand:/^(hand|wrist)$/,
  thigh:/^(thigh|upleg|upperleg)$/,shin:/^(calf|shin|leg|lowerleg|knee)$/,foot:/^(foot|ankle)$/,toe:/^(ball|toe|toebase|toes)$/};
function looseRoles(joints,side) {
  const out={}, word=side==='L'?'left':'right', letter=side.toLowerCase();
  joints.forEach((raw,i)=>{
    const name=raw.replace(/^.*[:|]/,'').replace(/^(def|org|mch|bip0*1|cc_base)[-_. ]/i,'').toLowerCase();
    const mine=name.startsWith(word)||name.endsWith(word)||new RegExp('(^|[_. -])'+letter+'([_. -]|$)').test(name);
    if (!mine) return;
    const core=name.replace(word,'').replace(new RegExp('(^|[_. -])'+letter+'(?=[_. -]|$)','g'),'').replace(/[^a-z]/g,'');
    for (const [role,test] of Object.entries(loose)) if (out[role]===undefined && test.test(core)) { out[role]=i; break; }
  });
  return out;
}

const up=(parents,i)=>{ const path=[]; for (let n=i;n>=0;n=parents[n]) path.push(n); return path; };

// Returns null when this is not a two-armed, two-legged figure. Then the player draws one capsule per bone.
export function rolesOf(person) {
  const {joints,parents}=person, at=new Map(joints.map((n,i)=>[n,i]));
  const style=at.has('LeftForeArm') && at.has('LeftShin')?'soma':at.has('left_elbow') && at.has('left_knee')?'smpl':at.has('left_elbow_skel')?'g1':'';
  const roles={};
  for (const side of sides) {
    const word=side==='L'?'Left':'Right';
    if (style) {
      const names=known[style](style==='soma'?word:word.toLowerCase());
      roles[side]=Object.fromEntries(Object.entries(names).filter(([,n])=>at.has(n)).map(([k,n])=>[k,at.get(n)]));
    } else roles[side]=looseRoles(joints,side);
    const s=roles[side];
    if (['arm','fore','hand','thigh','shin','foot'].some(k=>s[k]===undefined)) return null;
    if (new Set(Object.values(s)).size!==Object.values(s).length) return null;
    s.fingers=fingers.map(f=>['1','2','3','4','End'].map(n=>at.get(word+'Hand'+f+n)).filter(n=>n!==undefined));
    if (s.handEnd===undefined) s.handEnd=at.get(word+'HandMiddleEnd');
  }
  const left=up(parents,roles.L.arm), right=new Set(up(parents,roles.R.arm)), legs=new Set(up(parents,roles.L.thigh));
  const chest=left.find(i=>right.has(i)), hips=left.find(i=>legs.has(i) && up(parents,roles.R.thigh).includes(i));
  if (chest===undefined || hips===undefined || chest===hips) return null;
  roles.chest=chest;
  roles.hips=hips;
  const path=up(parents,chest);
  roles.spine=path.slice(1,path.indexOf(hips)).reverse();
  const named=re=>joints.findIndex(n=>re.test(n.replace(/^.*[:|]/,'')));
  let head=named(/^head$/i);
  if (head<0) head=joints.findIndex((n,i)=>i!==roles.L.clavicle && i!==roles.R.clavicle && !left.includes(i) && !right.has(i) && up(parents,i).includes(chest) && /neck|head/i.test(n));
  if (head>=0) {
    roles.head=head;
    const neck=up(parents,head).slice(1);
    roles.neck=neck.slice(0,Math.max(0,neck.indexOf(chest))).pop() ?? head;
    const top=named(/^(headend|head_end|headtop.*|headnub)$/i);
    if (top>=0) roles.top=top;
  }
  return roles;
}

// ---- bones of the figure -----------------------------------------------------------------------------------------

const B={pelvis:0,spineA:1,spineB:2,chest:3,neck:4,head:5};
const limb=['clavicle','armRoot','arm','fore','wrist','hand','thighRoot','thigh','shin','foot','toe'];
const firstLimb=6, firstFinger=firstLimb+limb.length*2;
export const boneCount=firstFinger+30;
const limbBone=(side,name)=>firstLimb+(side==='R'?limb.length:0)+limb.indexOf(name);
const fingerBone=(side,finger,link)=>firstFinger+(side==='R'?15:0)+finger*3+link;

// The bones of one limb, 'armL', 'armR', 'legL', 'legR' or 'head', and a body cut down to the skin those bones lead.
function limbBones(name) {
  const side=name.slice(-1), own=new Set(name==='head'?[B.neck,B.head]
    :(name.startsWith('arm')?['armRoot','arm','fore','wrist','hand']:['thighRoot','thigh','shin','foot','toe']).map(part=>limbBone(side,part)));
  if (name.startsWith('arm')) for (let f=0;f<5;f++) for (let k=0;k<3;k++) own.add(fingerBone(side,f,k));
  return own;
}
export function changeWeights(parts) {
  const weights=new Float32Array(boneCount);
  for (const [part,value] of Object.entries(parts)) {
    const bones=part==='body'?[B.pelvis,B.spineA,B.spineB,B.chest]:limbBones(part);
    for (const bone of bones) weights[bone]=value;
  }
  return weights;
}
export function limbMesh(mesh,name) {
  const own=limbBones(name);
  const faces=[];
  for (let i=0;i<mesh.faces.length;i+=3) {
    const a=mesh.faces[i], b=mesh.faces[i+1], c=mesh.faces[i+2];
    if (own.has(mesh.index[a*4]) && own.has(mesh.index[b*4]) && own.has(mesh.index[c*4])) faces.push(a,b,c);
  }
  return {...mesh,faces:new Uint32Array(faces)};
}

const joint=(P,i)=>[P[i*3],P[i*3+1],P[i*3+2]];
const local=(frame,v)=>[dot(frame[0],v),dot(frame[1],v),dot(frame[2],v)];
const outward=(frame,v)=>add(add(scale(frame[0],v[0]),scale(frame[1],v[1])),scale(frame[2],v[2]));

// Turns `from` onto `to` the shortest way and carries `v` along, so a limb keeps its twist while it swings.
function swing(v,from,to) {
  const axis=cross(from,to), c=dot(from,to);
  if (c<-.9999) return reject(v,to);
  return add(madd(cross(axis,v),v,c),scale(axis,dot(axis,v)/(1+c)));
}

// The rest directions of a neutral pose with the arms half lowered. It is only used to build the body.
const side1=side=>side==='L'?1:-1;
const restArm=side=>normal([.76*side1(side),-.65,0]);
const restFront=[0,0,1];
const restHinge=side=>cross(restArm(side),restFront);

// Frames of all bones from joint positions. `bind` holds the parts that never bend against each other.
function boneFrames(roles,P,bind,out) {
  const get=i=>joint(P,i), set=(i,origin,frame)=>{ out[i]={o:origin,f:frame}; };
  const hips=get(roles.hips), thighs=sides.map(s=>get(roles[s].thigh)), arms=sides.map(s=>get(roles[s].arm));
  const chest=get(roles.chest), spine=roles.spine.map(get);
  const above=length(sub(spine[0]||chest,lerp(thighs[0],thighs[1],.5)))>.02?spine[0]||chest:chest;
  const px=normal(sub(thighs[0],thighs[1]),[1,0,0]), py=normal(reject(sub(above,lerp(thighs[0],thighs[1],.5)),px),[0,1,0]);
  const pelvis=[px,py,cross(px,py)];
  set(B.pelvis,hips,pelvis);
  const neck=roles.neck===undefined?madd(chest,normal(sub(chest,hips)),length(sub(chest,hips))):get(roles.neck);
  const cx=sub(arms[0],arms[1]), chestFrame=frameY(sub(neck,chest),cx,px);
  set(B.chest,chest,chestFrame);
  const a=spine[0]||lerp(hips,chest,.4), b=spine.length>1?spine[spine.length-1]:lerp(a,chest,.5);
  set(B.spineA,a,frameY(sub(b,a),lerp(px,chestFrame[0],.33),px));
  set(B.spineB,b,frameY(sub(chest,b),lerp(px,chestFrame[0],.66),px));
  const head=roles.head===undefined?madd(neck,chestFrame[1],.1*bind.s):get(roles.head);
  const crown=roles.top===undefined?madd(head,length(sub(head,neck))>.02?normal(sub(head,neck)):chestFrame[1],.16*bind.s):get(roles.top);
  const eyes=roles.L.eye!==undefined && roles.R.eye!==undefined?sub(get(roles.L.eye),get(roles.R.eye)):null;
  const headFrame=frameY(sub(crown,head),eyes||chestFrame[0],chestFrame[0]);
  set(B.head,head,headFrame);
  set(B.neck,neck,frameY(sub(head,neck),lerp(chestFrame[0],headFrame[0],.5),chestFrame[0]));
  sides.forEach((side,n)=>{
    const r=roles[side], bone=name=>limbBone(side,name), arm=arms[n], fore=get(r.fore), hand=get(r.hand);
    const root=r.clavicle===undefined?madd(chest,sub(lerp(arms[0],arms[1],.5),chest),.85):get(r.clavicle);
    set(bone('clavicle'),root,frameY(sub(arm,root),chestFrame[1],chestFrame[2]));
    const armDir=normal(sub(fore,arm)), foreDir=normal(sub(hand,fore),armDir);
    const loosely=swing(outward(chestFrame,restHinge(side)),outward(chestFrame,restArm(side)),armDir);
    set(bone('armRoot'),arm,frameY(armDir,loosely));
    const elbow=cross(armDir,foreDir), sure=smooth(.12,.5,length(elbow));
    const hinge=normal(add(scale(loosely,1-sure),scale(normal(elbow,loosely),sure)),loosely);
    const armFrame=frameY(armDir,hinge,loosely), foreFrame=frameY(foreDir,armFrame[0],loosely);
    set(bone('arm'),arm,armFrame);
    set(bone('fore'),fore,foreFrame);
    const [,index,middle,,pinky]=r.fingers, knuckle=list=>list.length>2?get(list[1]):null;
    const tip=knuckle(middle) || (r.handEnd===undefined?null:get(r.handEnd));
    const palm=knuckle(index) && knuckle(pinky)?sub(knuckle(index),knuckle(pinky)):null;
    const handDir=tip?normal(sub(tip,hand),foreDir):foreDir;
    const handFrame=frameY(handDir,palm||swing(cross(foreFrame[0],foreFrame[1]),foreDir,handDir),foreFrame[2]);
    set(bone('hand'),hand,handFrame);
    set(bone('wrist'),fore,frameY(foreDir,handFrame[0],foreFrame[2]));
    r.fingers.forEach((list,f)=>{
      const links=f===0?list:list.slice(1);
      for (let k=0;k<3;k++) {
        const id=fingerBone(side,f,k);
        if (links.length>k+1) {
          const from=get(links[k]);
          set(id,from,frameY(sub(get(links[k+1]),from),handFrame[0],handFrame[2]));
        } else if (bind.fingers) {
          const fixed=bind.fingers[id];
          set(id,add(hand,outward(handFrame,fixed.o)),fixed.f.map(axis=>outward(handFrame,axis)));
        } else set(id,hand,handFrame);
      }
    });
    const thigh=thighs[n], shin=get(r.shin), foot=get(r.foot), thighDir=normal(sub(shin,thigh)), shinDir=normal(sub(foot,shin),thighDir);
    const side0=swing(px,scale(py,-1),thighDir);
    set(bone('thighRoot'),thigh,frameY(thighDir,side0,px));
    const toe=r.toe===undefined?null:get(r.toe), ahead=toe?normal(sub(toe,foot)):cross(side0,shinDir).map(v=>-v);
    const knee=cross(thighDir,shinDir), bent=smooth(.1,.45,length(knee));
    const lateral=add(add(scale(normal(knee,side0),bent),scale(reject(cross(ahead,shinDir),shinDir),.45)),scale(side0,.3));
    set(bone('thigh'),thigh,frameY(thighDir,lateral,side0));
    const shinFrame=frameY(shinDir,lateral,side0);
    set(bone('shin'),shin,shinFrame);
    const footFrame=frameY(ahead,shinFrame[0],px);
    set(bone('foot'),foot,footFrame);
    if (toe) {
      const end=r.toeEnd===undefined?null:get(r.toeEnd);
      set(bone('toe'),toe,end?frameY(sub(end,toe),footFrame[0],px):footFrame);
    } else set(bone('toe'),foot,footFrame);
  });
  return out;
}

const median=list=>list.sort((x,y)=>x-y)[list.length>>1];
const spanOf=(samples,a,b)=>median(samples.map(P=>length(sub(joint(P,a),joint(P,b)))));

// The neutral pose of this character: measured bone lengths and measured rigid offsets, standard directions.
function neutral(roles,samples,count) {
  const P=new Float32Array(count*3), put=(i,v)=>{ if (i!==undefined) P.set(v,i*3); };
  const span=(a,b)=>spanOf(samples,a,b);
  const leg=span(roles.L.thigh,roles.L.shin)+span(roles.L.shin,roles.L.foot);
  const s=clamp(leg/.854,.05,20), bind={s};
  const framed=samples.map(S=>boneFrames(roles,S,bind,[]));
  const steady=(bone,i)=>{ const list=samples.map((S,k)=>local(framed[k][bone].f,sub(joint(S,i),framed[k][bone].o))); return [0,1,2].map(a=>median(list.map(v=>v[a]))); };
  const hips=[0,0,0];
  put(roles.hips,hips);
  for (const side of sides) put(roles[side].thigh,steady(B.pelvis,roles[side].thigh));
  let at=hips, from=roles.hips;
  for (const i of [...roles.spine,roles.chest]) { at=add(at,[0,span(from,i),0]); put(i,at); from=i; }
  const chest=at, inChest=i=>add(chest,steady(B.chest,i));
  if (roles.neck!==undefined) {
    put(roles.neck,inChest(roles.neck));
    if (roles.head!==roles.neck) put(roles.head,madd(joint(P,roles.neck),normal([0,.96,.28]),span(roles.neck,roles.head)));
    const head=joint(P,roles.head);
    for (const i of [roles.top,roles.L.eye,roles.R.eye]) if (i!==undefined) put(i,add(head,steady(B.head,i)));
  }
  for (const side of sides) {
    const r=roles[side], sign=side1(side);
    if (r.clavicle!==undefined) {
      put(r.clavicle,inChest(r.clavicle));
      put(r.arm,add(joint(P,r.clavicle),scale(normal([.94*sign,0,-.33]),span(r.clavicle,r.arm))));
    } else put(r.arm,inChest(r.arm));
    const down=restArm(side), arm=joint(P,r.arm), fore=madd(arm,down,span(r.arm,r.fore)), hand=madd(fore,down,span(r.fore,r.hand));
    put(r.fore,fore);
    put(r.hand,hand);
    const frame=frameY(down,restFront), bone=limbBone(side,'hand');
    if (r.handEnd!==undefined) put(r.handEnd,madd(hand,down,span(r.hand,r.handEnd)));
    r.fingers.forEach((list,f)=>{
      if (list.length<2) return;
      const base=f===0?0:1;
      list.slice(0,base+1).forEach(i=>put(i,add(hand,outward(frame,steady(bone,i)))));
      const fan=f===0?normal([.55,.8,.1*sign]):normal([(2-f)*.045,1,0]), way=outward(frame,fan);
      for (let k=base+1;k<list.length;k++) put(list[k],madd(joint(P,list[k-1]),way,span(list[k-1],list[k])));
    });
    const thigh=joint(P,r.thigh), shin=add(thigh,[0,-span(r.thigh,r.shin),0]), foot=add(shin,[0,-span(r.shin,r.foot),0]);
    put(r.shin,shin);
    put(r.foot,foot);
    if (r.toe!==undefined) {
      const tilt=.36, toe=madd(foot,[0,-Math.sin(tilt),Math.cos(tilt)],span(r.foot,r.toe));
      put(r.toe,toe);
      if (r.toeEnd!==undefined) put(r.toeEnd,madd(toe,normal([0,-.24,.97]),span(r.toe,r.toeEnd)));
    }
  }
  return {P,s};
}

function restFingers(roles,P,s,frames) {
  const out={};
  for (const side of sides) {
    const hand=frames[limbBone(side,'hand')], sign=side1(side);
    fingers.forEach((_,f)=>{
      const links=f===0?roles[side].fingers[f]:roles[side].fingers[f].slice(1);
      if (links.length>3) return;
      const base=f===0?[.026,.028,.004*sign]:[(2.5-f)*.021+.004,.094-Math.abs(f-2)*.006,0];
      const way=f===0?normal([.55,.82,.12*sign]):normal([(2-f)*.045,1,0]), size=f===0?[.04,.03,.026]:[.04,.025,.02].map(v=>v*(f===4?.78:1));
      let at=scale(base,s);
      for (let k=0;k<3;k++) {
        out[fingerBone(side,f,k)]={o:at,f:frameY(way,[1,0,0]),length:size[k]*s};
        at=madd(at,way,size[k]*s);
      }
    });
    for (let f=0;f<5;f++) for (let k=0;k<3;k++) {
      const id=fingerBone(side,f,k);
      out[id] ??= {o:local(hand.f,sub(frames[id].o,hand.o)),f:frames[id].f.map(axis=>local(hand.f,axis)),length:0};
    }
  }
  return out;
}

// ---- the shape ---------------------------------------------------------------------------------------------------

const softly=(a,b,k)=>{ const h=Math.max(k-Math.abs(a-b),0)/k; return Math.min(a,b)-h*h*k*.25; };
function cone(a,b,r1,r2) { // a round cone from a to b
  const d=sub(b,a), l2=dot(d,d), rr=r1-r2, a2=l2-rr*rr, il2=1/l2, sr=Math.sign(rr)*rr*rr;
  return (x,y,z)=>{
    const px=x-a[0], py=y-a[1], pz=z-a[2], t=px*d[0]+py*d[1]+pz*d[2], u=t-l2;
    const qx=px*l2-d[0]*t, qy=py*l2-d[1]*t, qz=pz*l2-d[2]*t, x2=qx*qx+qy*qy+qz*qz, y2=t*t*l2, z2=u*u*l2, k=sr*x2;
    if (Math.sign(u)*a2*z2>k) return Math.sqrt(x2+z2)*il2-r2;
    if (Math.sign(t)*a2*y2<k) return Math.sqrt(x2+y2)*il2-r1;
    return (Math.sqrt(x2*a2*il2)+t*rr)*il2-r1;
  };
}
function egg(center,radii,frame) { // an ellipsoid
  const [cx,cy,cz]=center, [rx,ry,rz]=radii.map(v=>1/v);
  return (x,y,z)=>{
    let px=x-cx, py=y-cy, pz=z-cz;
    if (frame) [px,py,pz]=[px*frame[0][0]+py*frame[0][1]+pz*frame[0][2],px*frame[1][0]+py*frame[1][1]+pz*frame[1][2],px*frame[2][0]+py*frame[2][1]+pz*frame[2][2]];
    const ax=px*rx, ay=py*ry, az=pz*rz, k0=Math.sqrt(ax*ax+ay*ay+az*az), bx=ax*rx, by=ay*ry, bz=az*rz, k1=Math.sqrt(bx*bx+by*by+bz*bz);
    return k1<1e-9?-Math.min(...radii):k0*(k0-1)/k1;
  };
}
// Squeezes a shape along one axis through `center`, for a flat palm or a flat chest.
function flat(shape,center,axis,factor) {
  const n=(1/factor-1);
  return (x,y,z)=>{
    const h=((x-center[0])*axis[0]+(y-center[1])*axis[1]+(z-center[2])*axis[2])*n;
    return shape(x+axis[0]*h,y+axis[1]*h,z+axis[2]*h)*factor;
  };
}

// Each part: distance function, width of the soft join with the parts before it, and a bounding sphere to skip it far away.
function parts(roles,P,s,frames,handsOnly) {
  const list=[], at=i=>joint(P,i), put=(shape,join,center,radius)=>list.push({shape,join:join*s,center,radius:radius+join*s});
  const ball=(center,r)=>egg(center,r.map(v=>v*s));
  const bone=(a,b,r1,r2,join)=>put(cone(a,b,r1*s,r2*s),join,lerp(a,b,.5),length(sub(a,b))/2+Math.max(r1,r2)*s);
  const lump=(center,r,join,frame)=>put(egg(center,r.map(v=>v*s),frame),join,center,Math.max(...r)*s);
  const move=(p,x,y,z)=>[p[0]+x*s,p[1]+y*s,p[2]+z*s];
  if (handsOnly) {
    const side=handsOnly, r=roles[side], hand=frames[limbBone(side,'hand')], [X,Y,Z]=hand.f, wrist=hand.o, sign=side1(side);
    const point=(x,y,z)=>add(wrist,scale(outward(hand.f,[x,y,z]),s));
    const rows=[1,2,3,4].map(f=>frames[fingerBone(side,f,0)]);
    const middle=lerp(rows[0].o,rows[3].o,.5), depth=length(sub(middle,wrist))/s;
    put(flat(cone(point(0,-.022,0),point(0,.02,0),.0285*s,.0315*s),wrist,Z,.8),.01,wrist,.075*s);
    rows.forEach(row=>{
      const start=add(wrist,scale(sub(row.o,wrist),.3));
      put(flat(cone(start,row.o,.0155*s,.0128*s),row.o,Z,.92),.014,lerp(start,row.o,.5),length(sub(start,row.o))/2+.018*s);
    });
    lump(point(.022,depth*.42,-.004*sign),[.02,.034,.0165],.016,hand.f);
    for (let f=0;f<5;f++) {
      const size=f===0?[.0128,.0112,.0098,.0082]:f===4?[.0092,.0082,.0072,.0062]:[.0108,.0094,.0083,.0071];
      for (let k=0;k<3;k++) {
        const row=frames[fingerBone(side,f,k)];
        bone(row.o,madd(row.o,row.f[1],row.length),size[k],size[k+1],k===0?f===0?.012:.006:.002);
      }
    }
    const thumb=frames[fingerBone(side,0,0)];
    bone(point(.008,.012,0),thumb.o,.017,.0135,.014);
    return list;
  }
  const hips=at(roles.hips), chest=at(roles.chest), [armL,armR]=sides.map(k=>at(roles[k].arm)), [legL,legR]=sides.map(k=>at(roles[k].thigh));
  const legs=lerp(legL,legR,.5), wide=length(sub(legL,legR))/(.2*s), broad=length(sub(armL,armR))/(.33*s), shoulders=lerp(armL,armR,.5);
  const X=[1,0,0], back=[0,0,1];
  const waist=lerp(hips,chest,.62);
  lump([legs[0],mix(hips[1],legs[1],.35),mix(hips[2],legs[2],.4)],[.158*wide,.112,.108],.01);
  lump(move(waist,0,0,.004),[.133*mix(1,wide,.5),.135,.098],.07);
  const rib=lerp(chest,shoulders,.42);
  // The trunk stays one piece wherever a skeleton puts its chest joint.
  put(flat(cone(move(hips,0,.03,0),move(rib,0,-.05,.004),.116*s,.122*s),waist,[0,0,1],.8),.05,lerp(hips,rib,.5),length(sub(rib,hips))/2+.13*s);
  lump(move(rib,0,-.012,.008),[.158*broad,.178,.118],.07);
  put(flat(cone(move(lerp(armR,shoulders,.3),0,-.012,.004),move(lerp(armL,shoulders,.3),0,-.012,.004),.07*s,.07*s),shoulders,back,.95),.06,shoulders,.27*broad*s);
  for (const n of [-1,1]) lump(move(rib,n*.068*broad,.028,.074),[.074,.056,.042],.045);
  const neck=roles.neck===undefined?madd(shoulders,[0,1,0],.05*s):at(roles.neck), head=roles.head===undefined?madd(neck,[0,1,0],.13*s):frames[B.head].o;
  bone(move(neck,0,-.03,-.004),move(lerp(neck,head,.9),0,.02,0),.058,.053,.045);
  for (const arm of [armL,armR]) bone(move(neck,0,.018,-.012),move(lerp(shoulders,arm,.88),0,.012,-.008),.036,.05,.05);
  const skull=frames[B.head], on=(x,y,z)=>add(skull.o,scale(outward(skull.f,[x,y,z]),s));
  lump(on(0,.077,-.004),[.075,.092,.094],.012,skull.f);
  lump(on(0,.004,.036),[.053,.06,.056],.035,skull.f);
  lump(on(0,-.04,.062),[.026,.02,.022],.03,skull.f);
  put(cone(on(0,.042,.085),on(0,.008,.1),.0075*s,.0115*s),.016,on(0,.025,.092),.036*s);
  for (const side of sides) {
    const r=roles[side], sign=side1(side), arm=at(r.arm), fore=at(r.fore), hand=at(r.hand), dir=normal(sub(fore,arm)), out=[-dir[1]*sign,dir[0]*sign,0].map(v=>v*sign);
    const l1=length(sub(fore,arm)), l2=length(sub(hand,fore));
    lump(add(madd(arm,dir,.028*s),scale(out,.004*s*sign)),[.061,.078,.062],.05,frameY(dir,X));
    bone(madd(arm,dir,.02*s),fore,.05,.0385,.03);
    lump(move(madd(arm,dir,l1*.52),0,0,.012),[.034,.075,.03],.02,frameY(dir,X));
    lump(move(madd(arm,dir,l1*.5),0,0,-.014),[.034,.085,.028],.02,frameY(dir,X));
    bone(fore,madd(hand,dir,-.012*s),.0385,.0268,.012);
    lump(madd(fore,dir,l2*.24),[.043,.088,.041],.02,frameY(dir,X));
    const thigh=at(r.thigh), shin=at(r.shin), foot=at(r.foot), l3=length(sub(shin,thigh)), l4=length(sub(foot,shin));
    bone(move(thigh,.008*sign,-.02,-.004),move(shin,0,.02,.004),.087,.057,.045);
    lump(move(thigh,.004*sign,-l3*.36/s,.018),[.068,.15,.068],.03);
    lump(move(thigh,-.02*sign,.004,-.054),[.086,.09,.068],.05);
    bone(shin,move(foot,0,.03,-.002),.054,.0365,.03);
    lump(move(shin,0,.004,.018),[.04,.05,.036],.02);
    lump(move(shin,.004*sign,-l4*.27/s,-.022),[.047,.108,.046],.03);
    const toe=r.toe===undefined?move(foot,0,-.051,.132):at(r.toe), toeEnd=r.toeEnd===undefined?move(toe,0,-.016,.066):at(r.toeEnd);
    const ankle=(foot[1]-toe[1])/s+.02, sole=foot[1]-ankle*s;
    const shoe=[cone(move(foot,0,-ankle+.036,-.036),[toe[0],sole+.03*s,toe[2]-.012*s],.036*s,.036*s),
      flat(cone([toe[0]+.004*sign*s,sole+.026*s,toe[2]-.01*s],[toeEnd[0]-.004*sign*s,sole+.021*s,toeEnd[2]-.006*s],.046*s,.034*s),toe,[0,1,0],.72),
      cone(move(foot,0,.012,-.006),[toe[0],sole+.034*s,toe[2]-.03*s],.037*s,.027*s)];
    const middle=[(foot[0]+toe[0])/2,sole+.03*s,(foot[2]+toeEnd[2])/2];
    // The sole is cut flat, at the height where this character stands on the ground.
    put((x,y,z)=>{
      const d=softly(softly(shoe[0](x,y,z),shoe[1](x,y,z),.03*s),shoe[2](x,y,z),.03*s), cut=sole-y;
      const h=Math.max(.012*s-Math.abs(d-cut),0)/(.012*s);
      return Math.max(d,cut)+h*h*.003*s;
    },.02,middle,.2*s);
  }
  return list;
}

function distance(list) {
  const n=list.length, ball=new Float64Array(n*4), shapes=list.map(p=>p.shape), joins=Float64Array.from(list,p=>p.join);
  list.forEach((p,i)=>ball.set([...p.center,p.radius],i*4));
  return (x,y,z)=>{
    let d=1e3;
    for (let i=0;i<n;i++) {
      const dx=x-ball[i*4], dy=y-ball[i*4+1], dz=z-ball[i*4+2], reach=d+ball[i*4+3];
      if (reach<=0 || dx*dx+dy*dy+dz*dz>reach*reach) continue;
      const v=shapes[i](x,y,z), k=joins[i], h=Math.max(k-Math.abs(d-v),0)/k;
      d=Math.min(d,v)-h*h*k*.25;
    }
    return d;
  };
}

// Naive surface nets: one point per cell the surface passes through, joined by quads. Blocks far from it are skipped.
// An ordinary body takes about two million cells. A damaged file can ask for hundreds.
export const mostCells=12e6;
function polygonize(sdf,min,max,h) {
  const pad=h*3, base=min.map(v=>v-pad), size=max.map((v,i)=>Math.ceil((v+pad-base[i])/h/4)*4+1), [nx,ny,nz]=size, layer=nx*ny;
  if (!(layer*nz<=mostCells)) throw Error('proportions');
  const field=new Float32Array(layer*nz).fill(1), seen=new Uint8Array(layer*nz), reach=h*4*1.05, blocks=[];
  for (let k=0;k<nz-1;k+=4) for (let j=0;j<ny-1;j+=4) for (let i=0;i<nx-1;i+=4) {
    if (Math.abs(sdf(base[0]+(i+2)*h,base[1]+(j+2)*h,base[2]+(k+2)*h))>reach) continue;
    blocks.push(i+nx*j+layer*k);
    for (let c=k;c<=k+4;c++) for (let b=j;b<=j+4;b++) for (let a=i,n=i+nx*b+layer*c;a<=i+4;a++,n++) {
      if (seen[n]) continue;
      seen[n]=1;
      field[n]=sdf(base[0]+a*h,base[1]+b*h,base[2]+c*h);
    }
  }
  const cell=new Int32Array(layer*nz).fill(-1), points=[], faces=[], corner=new Float64Array(8), cells=[];
  const edges=[0,1,2,3,4,5,6,7,0,2,1,3,4,6,5,7,0,4,1,5,2,6,3,7], step=[0,1,nx,nx+1,layer,layer+1,layer+nx,layer+nx+1];
  for (const start of blocks) for (let c=0;c<4;c++) for (let b=0;b<4;b++) for (let a=0;a<4;a++) {
    const n=start+a+b*nx+c*layer;
    let mask=0;
    for (let e=0;e<8;e++) if (field[n+step[e]]<0) mask|=1<<e;
    if (mask===0 || mask===255) continue;
    for (let e=0;e<8;e++) corner[e]=field[n+step[e]];
    let x=0, y=0, z=0, hits=0;
    for (let e=0;e<24;e+=2) {
      const p=edges[e], q=edges[e+1];
      if ((mask>>p&1)===(mask>>q&1)) continue;
      const t=corner[p]/(corner[p]-corner[q]);
      x+=(p&1)+((q&1)-(p&1))*t; y+=(p>>1&1)+((q>>1&1)-(p>>1&1))*t; z+=(p>>2&1)+((q>>2&1)-(p>>2&1))*t;
      hits++;
    }
    cell[n]=points.length/3;
    cells.push(n);
    points.push(base[0]+(n%nx+x/hits)*h,base[1]+(Math.floor(n%layer/nx)+y/hits)*h,base[2]+(Math.floor(n/layer)+z/hits)*h);
  }
  const quad=(n,inside,along,u,v)=>{
    if (inside===(field[n+along]<0)) return;
    const a=cell[n], b=cell[n-u], c=cell[n-u-v], d=cell[n-v];
    if (a<0 || b<0 || c<0 || d<0) return;
    if (inside) faces.push(a,b,c,a,c,d); else faces.push(a,c,b,a,d,c);
  };
  for (const n of cells) { const inside=field[n]<0; quad(n,inside,1,nx,layer); quad(n,inside,nx,layer,1); quad(n,inside,layer,1,nx); }
  return {points:Float32Array.from(points),faces};
}

// Moves the points onto the exact surface and gives them its slope. Four samples around a point tell value and slope.
function surface(sdf,mesh,h) {
  const {points}=mesh, count=points.length/3, normals=new Float32Array(points.length), shade=new Float32Array(count), e=h*.4;
  for (let i=0;i<count;i++) {
    let x=points[i*3], y=points[i*3+1], z=points[i*3+2], nx=0, ny=0, nz=0;
    for (let k=0;k<2;k++) {
      const a=sdf(x+e,y-e,z-e), b=sdf(x-e,y-e,z+e), c=sdf(x-e,y+e,z-e), d=sdf(x+e,y+e,z+e);
      nx=a-b-c+d; ny=c+d-a-b; nz=b+d-a-c;
      const l=Math.sqrt(nx*nx+ny*ny+nz*nz)||1, off=clamp((a+b+c+d)/4,-h,h)*(k?.8:1);
      nx/=l; ny/=l; nz/=l;
      x-=nx*off; y-=ny*off; z-=nz*off;
    }
    points[i*3]=x; points[i*3+1]=y; points[i*3+2]=z;
    normals[i*3]=nx; normals[i*3+1]=ny; normals[i*3+2]=nz;
    // How open the space in front of the skin is: folds and armpits get darker.
    const near=h*3, far=h*11;
    shade[i]=.6*clamp(sdf(x+nx*near,y+ny*near,z+nz*near)/near,0,1)+.4*clamp(sdf(x+nx*far,y+ny*far,z+nz*far)/far,0,1);
  }
  return {...mesh,normals,shade};
}

// ---- which bone moves which piece of skin ------------------------------------------------------------------------

// Every point first belongs to its nearest bone. Near a border the shares are then spread over the neighbours a few
// times, which bends the skin over about the width of the joint.
function skinWeights(mesh,bones,rounds) {
  const {points,faces}=mesh, count=points.length/3, n=bones.length, start=new Uint8Array(count);
  const spans=bones.map(b=>{ const d=sub(b.b,b.a); return {a:b.a,d,l:Math.max(1e-8,dot(d,d)),r:1/(b.r*b.r)}; });
  for (let i=0;i<count;i++) {
    const x=points[i*3], y=points[i*3+1], z=points[i*3+2];
    let best=Infinity;
    for (let k=0;k<n;k++) {
      const {a,d,l,r}=spans[k], px=x-a[0], py=y-a[1], pz=z-a[2], t=clamp((px*d[0]+py*d[1]+pz*d[2])/l,0,1);
      const ex=px-d[0]*t, ey=py-d[1]*t, ez=pz-d[2]*t, away=(ex*ex+ey*ey+ez*ez)*r;
      if (away<best) { best=away; start[i]=k; }
    }
  }
  const first=new Uint32Array(count+1);
  for (let i=0;i<faces.length;i++) first[faces[i]+1]++;
  for (let i=0;i<count;i++) first[i+1]+=first[i];
  const near=new Uint32Array(faces.length), fill=first.slice(0,count);
  for (let i=0;i<faces.length;i+=3) for (let k=0;k<3;k++) near[fill[faces[i+k]]++]=faces[i+(k+1)%3];
  const mixed=new Uint8Array(count);
  let edge=[];
  const reachOut=i=>{ if (!mixed[i]) { mixed[i]=1; edge.push(i); } };
  for (let i=0;i<count;i++) for (let e=first[i];e<first[i+1];e++) if (start[near[e]]!==start[i]) { reachOut(i); reachOut(near[e]); }
  for (let round=1;round<rounds;round++) { const from=edge; edge=[]; for (const i of from) for (let e=first[i];e<first[i+1];e++) reachOut(near[e]); }
  const moving=[];
  for (let i=0;i<count;i++) if (mixed[i]) moving.push(i);
  let w=new Float32Array(count*n), next=new Float32Array(count*n);
  for (let i=0;i<count;i++) w[i*n+start[i]]=next[i*n+start[i]]=1;
  const sum=new Float32Array(n);
  for (let round=0;round<rounds;round++) {
    for (const i of moving) {
      sum.fill(0);
      const from=first[i], to=first[i+1], part=.6/Math.max(1,to-from), at=i*n;
      for (let e=from;e<to;e++) { const b=near[e]*n; for (let k=0;k<n;k++) sum[k]+=w[b+k]; }
      for (let k=0;k<n;k++) next[at+k]=w[at+k]*.4+sum[k]*part;
    }
    [w,next]=[next,w];
  }
  const index=new Uint8Array(count*4), weight=new Uint8Array(count*4);
  for (let i=0;i<count;i++) {
    if (!mixed[i]) { index[i*4]=bones[start[i]].id; weight[i*4]=255; continue; }
    // Two spans can belong to one bone, so shares are added up by bone first.
    const shares=new Map();
    for (let k=0;k<n;k++) { const v=w[i*n+k]; if (v>.004) shares.set(bones[k].id,(shares.get(bones[k].id)||0)+v); }
    const top=[...shares].sort((a,b)=>b[1]-a[1]).slice(0,4), total=top.reduce((t,[,v])=>t+v,0)||1;
    let left=255;
    top.forEach(([id,v],c)=>{ const share=c===top.length-1?left:Math.min(left,Math.round(v/total*255)); index[i*4+c]=id; weight[i*4+c]=share; left-=share; });
  }
  return {index,weight};
}

function mainBones(roles,P,frames) {
  const at=i=>joint(P,i), hips=at(roles.hips), chest=at(roles.chest), list=[], s1=frames[B.spineA].o, s2=frames[B.spineB].o;
  const put=(id,a,b,r)=>list.push({id,a,b,r});
  const legs=sides.map(k=>at(roles[k].thigh)), arms=sides.map(k=>at(roles[k].arm)), neck=frames[B.neck].o, head=frames[B.head].o;
  put(B.pelvis,madd(legs[0],sub(legs[1],legs[0]),.2),madd(legs[1],sub(legs[0],legs[1]),.2),1);
  put(B.pelvis,hips,lerp(hips,s1,.5),1);
  put(B.spineA,s1,s2,1);
  put(B.spineB,s2,lerp(s2,chest,.8),1);
  put(B.chest,chest,lerp(chest,neck,.85),1.25);
  put(B.neck,lerp(neck,head,.15),lerp(neck,head,.8),.55);
  put(B.head,madd(head,frames[B.head].f[1],length(sub(head,neck))*.1),madd(head,frames[B.head].f[1],length(sub(head,neck))*1.2),1);
  sides.forEach((side,n)=>{
    const r=roles[side], id=name=>limbBone(side,name), arm=arms[n], fore=at(r.fore), hand=at(r.hand), thigh=legs[n], shin=at(r.shin), foot=at(r.foot);
    const root=frames[id('clavicle')].o;
    put(id('clavicle'),lerp(root,arm,.55),lerp(root,arm,.95),.62);
    put(id('armRoot'),lerp(arm,fore,.06),lerp(arm,fore,.4),.6);
    put(id('arm'),lerp(arm,fore,.42),fore,.6);
    put(id('fore'),fore,lerp(fore,hand,.45),.6);
    put(id('wrist'),lerp(fore,hand,.5),lerp(fore,hand,.92),.6);
    put(id('hand'),hand,madd(hand,sub(hand,fore),.3),.6);
    put(id('thighRoot'),lerp(thigh,shin,.08),lerp(thigh,shin,.35),.85);
    put(id('thigh'),lerp(thigh,shin,.4),shin,.7);
    put(id('shin'),shin,lerp(shin,foot,.93),.7);
    const toe=r.toe===undefined?null:at(r.toe);
    put(id('foot'),foot,toe?lerp(foot,toe,.82):add(foot,[0,-.04,.1]),.6);
    if (toe) put(id('toe'),lerp(toe,frames[id('toe')].f[1].map((v,k)=>toe[k]+v),.02),madd(toe,frames[id('toe')].f[1],.07*length(sub(shin,foot))/.42),.6);
  });
  return list;
}
function handBones(side,frames) {
  const hand=frames[limbBone(side,'hand')], list=[{id:limbBone(side,'hand'),a:hand.o,b:lerp(hand.o,frames[fingerBone(side,2,0)].o,.85),r:1.7}];
  for (const f of [1,4]) list.push({id:limbBone(side,'hand'),a:hand.o,b:lerp(hand.o,frames[fingerBone(side,f,0)].o,.85),r:1.2});
  for (let f=0;f<5;f++) for (let k=0;k<3;k++) {
    const row=frames[fingerBone(side,f,k)];
    list.push({id:fingerBone(side,f,k),a:row.o,b:madd(row.o,row.f[1],row.length),r:1});
  }
  return list;
}

function box(list) {
  const min=[Infinity,Infinity,Infinity], max=[-Infinity,-Infinity,-Infinity];
  for (const p of list) for (let i=0;i<3;i++) { min[i]=Math.min(min[i],p.center[i]-p.radius); max[i]=Math.max(max[i],p.center[i]+p.radius); }
  return [min,max];
}

function joinMeshes(meshes) {
  const total=meshes.reduce((n,m)=>n+m.points.length/3,0), faces=meshes.reduce((n,m)=>n+m.faces.length,0);
  const out={points:new Float32Array(total*3),normals:new Float32Array(total*3),shade:new Uint8Array(total),part:new Uint8Array(total),
    index:new Uint8Array(total*4),weight:new Uint8Array(total*4),faces:new Uint32Array(faces)};
  let v=0, f=0;
  for (const m of meshes) {
    const n=m.points.length/3;
    out.points.set(m.points,v*3); out.normals.set(m.normals,v*3); out.index.set(m.index,v*4); out.weight.set(m.weight,v*4);
    for (let i=0;i<n;i++) { out.shade[v+i]=Math.round(m.shade[i]*255); out.part[v+i]=m.part; }
    for (let i=0;i<m.faces.length;i++) out.faces[f+i]=m.faces[i]+v;
    v+=n; f+=m.faces.length;
  }
  return out;
}

// The slow part, about a third of a second. The player runs it in a worker, see motion-stage-worker.js.
export function buildBody({roles,P,s,frames}) {
  const meshes=[], grow=(list,bones,h,rounds,part)=>{
    const sdf=distance(list), [min,max]=box(list), mesh=surface(sdf,polygonize(sdf,min,max,h),h);
    meshes.push({...mesh,...skinWeights(mesh,bones,rounds),part});
  };
  grow(parts(roles,P,s,frames),mainBones(roles,P,frames),.0125*s,9,0);
  for (const side of sides) grow(parts(roles,P,s,frames,side),handBones(side,frames),.0042*s,5,1);
  return joinMeshes(meshes);
}

// ---- what the player uses ----------------------------------------------------------------------------------------

// `samples` are a few poses of the take, spread over its length. Returns null for a figure without two arms and legs.
export function createFigure(person,samples) {
  const roles=rolesOf(person);
  if (!roles) return null;
  const {P,s}=sameProportions(person,samples,()=>neutral(roles,samples,person.count)), bind={s};
  let frames=boneFrames(roles,P,bind,[]);
  bind.fingers=restFingers(roles,P,s,frames);
  frames=boneFrames(roles,P,bind,[]);
  for (const side of sides) for (let f=0;f<5;f++) {
    const links=f===0?roles[side].fingers[f]:roles[side].fingers[f].slice(1);
    for (let k=0;k<3;k++) {
      const row=frames[fingerBone(side,f,k)];
      row.length=links.length>k+1?length(sub(joint(P,links[k+1]),joint(P,links[k]))):bind.fingers[fingerBone(side,f,k)].length;
    }
  }
  const inverse=frames.map(row=>({q:conjugate(quatOfFrame(row.f)),o:row.o}));
  const scratch=[];
  const at=i=>joint(P,i);
  return {
    roles, size:s, height:(roles.top!==undefined?at(roles.top)[1]:roles.head!==undefined?at(roles.head)[1]+.17*s:at(roles.chest)[1]+.56*s)-(at(roles.L.foot)[1]-.071*s),
    // Everything the body is grown from. Characters with the same proportions share one body.
    recipe:{roles,P,s,frames}, key:person.joints.length+'|'+Array.from(P,v=>Math.round(v*400)).join(),
    // Places the colours of shoes, gloves and face are cut at, in the neutral pose.
    marks:{wrist:sides.map(k=>at(roles[k].hand)),arm:sides.map(k=>normal(sub(at(roles[k].hand),at(roles[k].fore)))),
      ankle:at(roles.L.foot)[1],waist:[at(roles.hips)[1]+.055*s,0,0],face:add(frames[B.head].o,scale(outward(frames[B.head].f,[0,.047,.09]),s)),size:s},
    // Eight numbers per bone: a rotation and half its translation (a dual quaternion), ready for the graphics card.
    bones(pose,out) {
      boneFrames(roles,pose,bind,scratch);
      for (let i=0;i<boneCount;i++) {
        const q=quatMul(quatOfFrame(scratch[i].f),inverse[i].q), t=sub(scratch[i].o,rotate(q,inverse[i].o)), d=quatMul([t[0],t[1],t[2],0],q);
        out.set(q,i*8);
        for (let k=0;k<4;k++) out[i*8+4+k]=d[k]*.5;
      }
      return out;
    }
  };
}

// Where the trunk points on the ground, as a yaw angle. 0 = towards +Z.
export function headingOf(roles,pose) {
  const x=sub(joint(pose,roles.L.thigh),joint(pose,roles.R.thigh));
  return Math.hypot(x[0],x[2])<1e-4?0:Math.atan2(-x[2],x[0]);
}

// Thickness of a plain bone line, by how long the bone is. Fingers stay thin.
export function boneRadius(person,pose,i) {
  const p=person.parents[i];
  if (p<0) return 0;
  return clamp(length(sub(joint(pose,i),joint(pose,p)))*.09,.004,.02);
}
