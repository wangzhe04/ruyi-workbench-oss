// Turns "this take at this moment, shown like this" into the plain lists the renderer draws. No DOM, no WebGL.
import { samplePose, sampleThing, sampleChain, sceneBounds, contactBits, present, rowAt, jointAt } from './motion-stage-data.js';
import { createFigure, rolesOf, headingOf, boneRadius, boneCount } from './motion-stage-body.js';
import { clamp, normal, quatMul, conjugate, rotate, sub, cross } from './motion-stage-math.js';

const linear=hex=>[1,3,5].map(i=>(parseInt(hex.slice(i,i+2),16)/255)**2.2);
const alpha=(hex,a)=>[...linear(hex),a];
// Top and trousers. None of them looks like bare skin.
const suitHex=[['#a9b8d8','#55648a'],['#e6b83f','#6f5520'],['#7fcfae','#2f6a55'],['#b99bea','#594487'],['#e2739f','#7a3352'],['#6fc7dc','#2b6272'],
  ['#b6d15c','#566a25'],['#e8794a','#7b3a20']];
const suits=suitHex.map(pair=>pair.map(linear));
export const suitCount=suits.length;
export const sideTint={left:linear('#3f86ff'),right:linear('#ff8b3d'),middle:linear('#c3cede')};
export const sideCss={left:'#5b97ff',right:'#ff9850'};

// The same scene for the dark and the light page. Colours are linear light, `page` holds those of the controls as CSS and
// `backdrop` the sky from its bright middle to the edge.
export const looks={
  dark:{direction:normal([.5,.8,.62]),sun:[1,.96,.9],sky:[.36,.42,.54],earth:[.13,.12,.13],line:alpha('#8496bb',.5),floor:alpha('#2a3550',.7),
    shade:[0,0,.01,.72],suit:1,glove:linear('#c3ccdb'),shoe:linear('#2b3140'),face:linear('#141925'),thing:linear('#8d8372'),
    backdrop:['#33405f','#1d263b','#131a2a'],page:{glass:'rgba(17,23,38,.82)',ink:'#e6ebf5','ink-2':'#aab6cd',edge:'rgba(160,178,215,.2)',rail:'rgba(150,168,205,.28)',
      range:'rgba(110,150,255,.38)',fill:'#5f86f0',head:'#f3f6fd'}},
  light:{direction:normal([.5,.85,.6]),sun:[.98,.95,.9],sky:[.6,.65,.74],earth:[.36,.34,.33],line:alpha('#6d7fa3',.26),floor:alpha('#eef2f9',.85),
    shade:alpha('#27324a',.42),suit:.92,glove:linear('#b9c3d3'),shoe:linear('#2f3646'),face:linear('#1a2030'),thing:linear('#a4967f'),
    backdrop:['#ffffff','#eaf0f9','#d5dfee'],page:{glass:'rgba(255,255,255,.88)',ink:'#1c2536','ink-2':'#55627b',edge:'rgba(70,92,135,.2)',rail:'rgba(80,100,145,.2)',
      range:'rgba(60,105,230,.3)',fill:'#2f62dd',head:'#ffffff'}}
};

for (const look of Object.values(looks)) {
  look.page.sky=`radial-gradient(120% 90% at 50% 18%, ${look.backdrop[0]} 0%, ${look.backdrop[1]} 55%, ${look.backdrop[2]} 100%)`;
  suitHex.forEach(([top],i)=>{ look.page['suit-'+i]=top; });
}

// Parts of a scene by what they are. The numbers are light: paint, wood, metal, rubber. The last value is how solid it is.
const materials={seat:['#6d5a4c',1],back:['#6d5a4c',1],handle:['#3f4654',1],wheel:['#2d3038',1],panel:['#8a93a6',1],frame:['#59606e',1],floor:['#6f7480',1],glass:['#a9cfe8',.26]};
const made=Object.fromEntries(Object.entries(materials).map(([k,[hex,solid]])=>[k,{tint:linear(hex),solid}]));
const hair=linear('#4a3a34'), cloth=linear('#a3485a'), past=linear('#9fb0cc');

const sideOf=name=>/left|(^|[_. ])l([_. ]|$)/i.test(name)?'left':/right|(^|[_. ])r([_. ]|$)/i.test(name)?'right':'middle';

// Which joints a trail follows, found by what the joint is and not by how a rig calls it.
export const trailParts=['hands','feet','hips','head'];
function trailJoints(roles,parts) {
  const list=[];
  for (const [key,side] of [['L','left'],['R','right']]) {
    if (parts.has('hands')) list.push([roles[key].hand,sideTint[side]]);
    if (parts.has('feet')) list.push([roles[key].foot,sideTint[side]]);
  }
  if (parts.has('hips')) list.push([roles.hips,linear('#c98bff')]);
  if (parts.has('head') && roles.head!==undefined) list.push([roles.head,linear('#57d6a5')]);
  return list;
}

class Numbers { // a growing list of floats that is reused every frame
  constructor(size) { this.data=new Float32Array(size); this.length=0; }
  push(...values) {
    if (this.length+values.length>this.data.length) { const next=new Float32Array(this.data.length*2); next.set(this.data); this.data=next; }
    this.data.set(values,this.length);
    this.length+=values.length;
  }
  take() { const out=this.data.subarray(0,this.length); this.length=0; return out; }
}

// Moves a take on the ground, to lay the start of one over the start of another.
export function placement(from,to) {
  const turn=to.heading-from.heading, c=Math.cos(turn), s=Math.sin(turn);
  return {move(p) {
    for (let i=0;i<p.length;i+=3) {
      const x=p[i]-from.x, z=p[i+2]-from.z;
      p[i]=x*c+z*s+to.x;
      p[i+2]=z*c-x*s+to.z;
    }
    return p;
  },turn:[0,Math.sin(turn/2),0,Math.cos(turn/2)]};
}

export function openTake(scene,{suit=0}={}) {
  const bounds=sceneBounds(scene), moments=[0,.17,.34,.5,.67,.84,1].map(t=>Math.round(t*(scene.frames-1)));
  const people=scene.characters.map((person,i)=>{
    const poses=moments.map(f=>samplePose(person,scene.frames,f)), roles=rolesOf(person);
    let figure=null;
    try { figure=createFigure(person,poses); } catch { figure=null; }
    const first=poses[0], hips=roles?roles.hips:0, seat=person.seat ?? i;
    return {person,roles,figure,mesh:null,seat,suit:suits[(suit+seat)%suits.length],suitIndex:(suit+seat)%suits.length,sides:person.joints.map(sideOf),
      heading:roles?headingOf(roles,first):0,start:[first[hips*3],first[hips*3+1],first[hips*3+2]],hips,
      bones:new Float32Array(boneCount*8),pose:new Float32Array(person.count*3),scratch:new Float32Array(person.count*3),ghosts:[]};
  });
  // The middle of everybody, smoothed over most of a second: the view glides along instead of shaking.
  // While nobody is there it waits where the last one was, or where the first one will be.
  const {frames,fps}=scene, path=new Float32Array(frames*3), one=[0,0,0];
  let known=-1;
  for (let f=0;f<frames;f++) {
    const there=people.filter(p=>present(p.person,f));
    for (const p of there) { jointAt(p.person,frames,f,p.hips,one); for (let k=0;k<3;k++) path[f*3+k]+=one[k]/there.length; }
    if (there.length) { if (known<0) for (let g=0;g<f;g++) path.copyWithin(g*3,f*3,f*3+3); known=f; }
    else if (known>=0) path.copyWithin(f*3,known*3,known*3+3);
  }
  const wide=Math.max(1,Math.round(fps*.45)), glide=new Float32Array(path.length);
  for (let k=0;k<3;k++) {
    let sum=0, count=0;
    for (let f=0;f<Math.min(frames,wide);f++) { sum+=path[f*3+k]; count++; }
    for (let f=0;f<frames;f++) {
      if (f+wide<frames) { sum+=path[(f+wide)*3+k]; count++; }
      if (f-wide-1>=0) { sum-=path[(f-wide-1)*3+k]; count--; }
      glide[f*3+k]=sum/count;
    }
  }
  const flat=[0,2].map(k=>(bounds.min[k]+bounds.max[k])/2);
  const spread=Math.max(bounds.max[0]-bounds.min[0],bounds.max[2]-bounds.min[2]);
  return {scene,people,bounds,glide,spread,ground:bounds.min[1]<-.15?bounds.min[1]:0,
    heading:people[0].heading,start:people[0].start,middle:[flat[0],(Math.min(0,bounds.min[1])+bounds.max[1])/2,flat[1]],height:Math.max(...people.map(p=>p.figure?p.figure.height:bounds.max[1]-bounds.min[1])),
    crowd:new Set(people.map(p=>p.seat)).size>1,
    things:scene.objects.map(item=>({item,at:{position:new Float32Array(3),rotation:new Float32Array(4)}}))};
}

export function glideAt(take,time,out=[0,0,0]) {
  const last=take.scene.frames-1, t=clamp(time,0,last), a=Math.floor(t), b=Math.min(last,a+1);
  for (let k=0;k<3;k++) out[k]=take.glide[a*3+k]+(take.glide[b*3+k]-take.glide[a*3+k])*(t-a);
  return out;
}

// The poses a ghost shows: the authored key poses before and after now, or a fixed step when there are none.
export function ghostFrames(scene,index,time) {
  const keys=scene.marks.filter(m=>m.kind==='key' && (m.character===null || m.character===index)).map(m=>m.frame), now=Math.round(time);
  if (keys.length>1) return [keys.filter(f=>f<now).pop(),keys.find(f=>f>now)];
  const step=Math.max(2,Math.round(scene.fps*.3));
  return [now-step>=0?now-step:undefined,now+step<scene.frames?now+step:undefined];
}

// One painter per picture on the canvas. It reuses its lists from one drawing to the next.
export function createPainter() {
  const rods=new Numbers(12*400), ribbons=new Numbers(14*600), discs=new Numbers(8*32), sheets=new Numbers(9*600);

  function skeleton(p,pose,light) {
    const {person,sides}=p;
    for (let i=0;i<person.count;i++) {
      const parent=person.parents[i];
      const c=sides[i]==='middle'?light.map((v,k)=>v*.5+sideTint.middle[k]*.5):sideTint[sides[i]];
      if (parent<0) { rods.push(pose[i*3],pose[i*3+1],pose[i*3+2],.02,pose[i*3],pose[i*3+1],pose[i*3+2],.02,...c,1); continue; }
      const r=boneRadius(person,pose,i);
      rods.push(pose[parent*3],pose[parent*3+1],pose[parent*3+2],r,pose[i*3],pose[i*3+1],pose[i*3+2],r*.6,...c,1);
      rods.push(pose[i*3],pose[i*3+1],pose[i*3+2],r*1.35,pose[i*3],pose[i*3+1],pose[i*3+2],r*1.35,...c.map(v=>v*.55),1);
    }
  }

  function feet(p,pose,mask,ground) {
    const {roles,figure}=p;
    if (!roles) return;
    const s=figure?figure.size:1;
    for (const [side,key,heel,toe] of [['left','L',contactBits.leftHeel,contactBits.leftToe],['right','R',contactBits.rightHeel,contactBits.rightToe]]) {
      for (const [bit,joint,lift,radius] of [[heel,roles[key].foot,.071,.06],[toe,roles[key].toe,.02,.052]]) {
        if (!(mask&bit) || joint===undefined) continue;
        const y=pose[joint*3+1]-lift*s;
        discs.push(pose[joint*3],Math.max(ground,Math.abs(y-ground)<.12?ground:y)+.004,pose[joint*3+2],radius*s*1.15,...(side==='left'?[.24,.53,1]:[1,.55,.24]),.95);
      }
    }
  }

  // Hair and ropes are thin tubes. Neighbouring chains of one cloth span a surface, seen from both sides.
  function loose(p,frames,time,place,suit) {
    const {person}=p, cloths=new Map();
    for (const chain of person.chains || []) {
      const at=sampleChain(person,chain,frames,time);
      if (place) place.move(at);
      if (chain.cloth) { if (!cloths.has(chain.cloth)) cloths.set(chain.cloth,[]); cloths.get(chain.cloth).push({chain,at}); continue; }
      const c=/hair|ear|tail/i.test(chain.kind)?hair:suit[1], r=Math.max(chain.radius,.004);
      for (let i=0;i<chain.points-1;i++) rods.push(at[i*3],at[i*3+1],at[i*3+2],r,at[i*3+3],at[i*3+4],at[i*3+5],i===chain.points-2?r*.55:r,...c,1);
    }
    for (const list of cloths.values()) {
      list.sort((a,b)=>a.chain.column-b.chain.column);
      if (list.length===1) list.push(list[0]);
      const wide=list.length, long=Math.min(...list.map(l=>l.chain.points)), point=(c,r)=>{ const l=list[clamp(c,0,wide-1)].at, k=clamp(r,0,long-1)*3; return [l[k],l[k+1],l[k+2]]; };
      const slope=(c,r)=>normal(cross(sub(point(c+1,r),point(c-1,r)),sub(point(c,r+1),point(c,r-1))),[0,0,1]);
      for (let c=0;c<wide-1;c++) for (let r=0;r<long-1;r++) for (const [x,y] of [[0,0],[0,1],[1,0],[1,0],[0,1],[1,1]]) sheets.push(...point(c+x,r+y),...slope(c+x,r+y),...cloth);
    }
  }

  function trail(p,take,joint,color,time,place) {
    const {scene}=take, {person}=p, reach=Math.round(scene.fps*1.2), from=Math.max(0,Math.floor(time)-reach), to=Math.min(scene.frames-1,Math.ceil(time)+reach);
    const one=[0,0,0], display=color.map(v=>v**(1/2.2));
    let before=null, beforeAlpha=0;
    for (let f=from;f<=to;f++) {
      if (!present(person,f)) { before=null; continue; }
      jointAt(person,scene.frames,f,joint,one);
      if (place) place.move(one);
      const a=(1-Math.abs(f-time)/(reach+1))**.8*(f>time?.45:1);
      if (before) ribbons.push(...before,...one,...display,beforeAlpha,...display,a);
      // One dot per frame: wide gaps are fast, close dots are slow.
      if (a>.25) rods.push(...one,.0045,...one,.0045,...color.map(v=>v*1.2),1);
      before=[...one];
      beforeAlpha=a;
    }
  }

  // Everything of one take for one picture. `share` lets a second take join the same picture. `shadow`: only the figure, pale, as it was.
  function paint(take,time,{look,shape,things,contacts,trails,ghosts,place=null,faint=false,share=null,shadow=false}) {
    const {scene}=take, pane=share || {figures:[],things:[],near:[],heads:[],low:[Infinity,Infinity],high:[-Infinity,-Infinity],top:0};
    const frame=clamp(Math.round(time),0,scene.frames-1);
    take.people.forEach((p,index)=>{
      if (!present(p.person,frame)) return;
      const pose=samplePose(p.person,scene.frames,time,p.pose,p.scratch);
      if (place) place.move(pose);
      for (let i=0;i<pose.length;i+=3) {
        pane.low[0]=Math.min(pane.low[0],pose[i]); pane.high[0]=Math.max(pane.high[0],pose[i]);
        pane.low[1]=Math.min(pane.low[1],pose[i+2]); pane.high[1]=Math.max(pane.high[1],pose[i+2]);
        pane.top=Math.max(pane.top,pose[i+1]);
      }
      const suit=p.suit.map(c=>c.map(v=>v*look.suit)), solid=p.figure && p.mesh && shape!=='bones';
      const dress=(bones,extra)=>({mesh:p.mesh,bones,tint:suit[0],marks:p.figure.marks,
        colors:{legs:suit[1],shoe:look.shoe,glove:look.glove,face:look.face,left:sideTint.left,right:sideTint.right,sides:1},...extra});
      if (shadow) { if (solid) pane.figures.push(dress(p.figure.bones(pose,p.bones),{ghost:.8,tint:past})); else skeleton(p,pose,past); return; }
      if (solid) pane.figures.push(dress(p.figure.bones(pose,p.bones),shape==='both'?{ghost:.55,casts:true}:faint?{ghost:.8,casts:true}:null));
      if (!solid || shape==='both' || faint) skeleton(p,pose,suit[0]);
      if (ghosts && solid && !faint) ghostFrames(scene,index,time).forEach((f,n)=>{
        if (f===undefined || !present(p.person,f)) return;
        const past=samplePose(p.person,scene.frames,f);
        if (place) place.move(past);
        p.ghosts[n] ??= new Float32Array(boneCount*8);
        pane.figures.push(dress(p.figure.bones(past,p.ghosts[n]),{ghost:.75,tint:n?[1,.55,.12]:[.2,.48,1]}));
      });
      loose(p,scene.frames,time,place,suit);
      if (contacts && p.person.contacts) feet(p,pose,p.person.contacts[rowAt(p.person,scene.frames,frame)],take.ground);
      if (p.roles) {
        for (const joint of trailJoints(p.roles,trails)) trail(p,take,joint[0],joint[1],time,place);
        const s=p.figure?p.figure.size:1;
        for (const [joint,r] of [[p.roles.L.foot,.075],[p.roles.R.foot,.075],[p.roles.L.toe,.06],[p.roles.R.toe,.06],[p.hips,.15],[p.roles.L.shin,.07],[p.roles.R.shin,.07]]) {
          if (joint!==undefined && pose[joint*3+1]-take.ground<r*3.4) pane.near.push([pose[joint*3],pose[joint*3+1],pose[joint*3+2],r*s]);
        }
      }
      const head=p.roles?.top ?? p.roles?.head ?? p.hips;
      pane.heads.push({at:[pose[head*3],pose[head*3+1]+.14,pose[head*3+2]],take,name:p.person.name,seat:p.seat,suit:p.suitIndex});
    });
    if (things) take.things.forEach(({item,at})=>{
      if (!present(item,frame)) return;
      sampleThing(item,scene.frames,time,at);
      const position=[...at.position], rotation=place?quatMul(place.turn,at.rotation):[...at.rotation];
      if (place) place.move(position);
      pane.things.push({shape:item.shape,position,rotation,...(Object.hasOwn(made,item.kind)?made[item.kind]:{tint:item.still?look.thing.map(v=>v*.62):look.thing,solid:1})});
    });
    pane.near.sort((a,b)=>a[1]-b[1]);
    return pane;
  }

  // Ends one picture: the lists stay valid until the same painter paints again.
  function close(pane) {
    pane.rods=rods.take();
    pane.ribbons=ribbons.take();
    pane.discs=discs.take();
    pane.sheets=sheets.take();
    return pane;
  }
  return {paint,close};
}

// How much of the figures the things of the scene hide from this side, 0 to 1. It picks the first view.
export function hidden(take,yaw,pitch,distance) {
  const {scene}=take, boxes=scene.objects.filter(o=>o.shape.type==='box'), looksAt=[], at={position:new Float32Array(3),rotation:new Float32Array(4)};
  if (!boxes.length) return 0;
  let blocked=0, all=0;
  for (let n=0;n<8;n++) {
    const f=Math.round(n/7*(scene.frames-1)), middle=glideAt(take,f), c=Math.cos(pitch);
    const eye=[middle[0]+Math.sin(yaw)*c*distance,middle[1]+Math.sin(pitch)*distance,middle[2]+Math.cos(yaw)*c*distance];
    looksAt.length=0;
    for (const p of take.people) {
      if (!present(p.person,f)) continue;
      const pose=samplePose(p.person,scene.frames,f), r=p.roles, joints=r?[r.head??p.hips,p.hips,r.L.hand,r.R.hand,r.L.foot,r.R.foot]:[p.hips];
      for (const j of joints) looksAt.push([pose[j*3],pose[j*3+1],pose[j*3+2]]);
    }
    const solid=boxes.filter(o=>present(o,f)).map(o=>{ sampleThing(o,scene.frames,f,at); return {p:[...at.position],q:conjugate([...at.rotation]),h:o.shape.size.map(v=>v/2)}; });
    for (const to of looksAt) {
      all++;
      if (solid.some(b=>{
        const a=rotate(b.q,sub(eye,b.p)), d=sub(rotate(b.q,sub(to,b.p)),a);
        let near=0, far=.97;
        for (let k=0;k<3;k++) {
          if (Math.abs(d[k])<1e-9) { if (Math.abs(a[k])>b.h[k]) return false; continue; }
          const x=(-b.h[k]-a[k])/d[k], y=(b.h[k]-a[k])/d[k];
          near=Math.max(near,Math.min(x,y)); far=Math.min(far,Math.max(x,y));
        }
        return near<far;
      })) blocked++;
    }
  }
  return all?blocked/all:0;
}

// The space two takes need when the second one is laid over the first.
export function boundsTogether(a,b,place) {
  const min=[...a.bounds.min], max=[...a.bounds.max], {scene}=b;
  for (const p of b.people) for (let f=0;f<scene.frames;f+=Math.max(1,scene.frames>>6)) {
    if (!present(p.person,f)) continue;
    const pose=samplePose(p.person,scene.frames,f);
    place?.move(pose);
    for (let i=0;i<pose.length;i++) { const k=i%3; if (pose[i]<min[k]) min[k]=pose[i]; if (pose[i]>max[k]) max[k]=pose[i]; }
  }
  return {min,max};
}
