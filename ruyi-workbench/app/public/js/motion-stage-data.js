// Reads what the 3D player can show: the compact viewer file of the motion engine (ruyi.motion.view.v1), or a motion
// file (.npz) directly. Both end up as the same scene. Everything here comes from a component, so every length, count
// and number is checked before it is used, and names are only ever plain text. No DOM, no WebGL.

export const viewSchema='ruyi.motion.view.v1';
export const limits=Object.freeze({bytes:64*1024*1024, frames:9600, fps:240, characters:16, joints:256, objects:64,
  samples:24e6, cameras:16, keys:400, marks:400, points:2048, faces:8192, chains:64, links:256, name:80, sentence:240, metres:1e4, layered:48, props:512});
export const contactBits=Object.freeze({leftHeel:1,leftToe:2,rightHeel:4,rightToe:8});

export class StageDataError extends Error {
  constructor(code,detail) { super(code+(detail?': '+detail:'')); this.code=code; }
}
const bad=(code,detail)=>{ throw new StageDataError(code,detail); };
const whole=(n,lo,hi)=>Number.isSafeInteger(n) && n>=lo && n<=hi;
const finite=n=>typeof n==='number' && Number.isFinite(n) && Math.abs(n)<=limits.metres;
const vector=(v,n)=>Array.isArray(v) && v.length===n && v.every(finite);
// One line of plain text. The page writes it with textContent, never as markup.
export const plainName=(value,fallback='',size=limits.name)=>typeof value==='string'
  ? value.replace(/[\u0000-\u001f\u007f\u200b-\u200f\u2028-\u202e\u2066-\u2069]+/g,' ').replace(/\s+/g,' ').trim().slice(0,size)||fallback : fallback;
const littleEndian=new Uint8Array(new Uint16Array([1]).buffer)[0]===1;

function block(text,Type,length,name) {
  const bytes=length*Type.BYTES_PER_ELEMENT;
  if (typeof text!=='string' || text.length>Math.ceil(bytes/3)*4+4) bad('size',name);
  let raw;
  try { raw=atob(text); } catch { bad('encoding',name); }
  if (raw.length!==bytes) bad('size',name);
  const out=new Uint8Array(bytes);
  for (let i=0;i<bytes;i++) out[i]=raw.charCodeAt(i);
  if (!littleEndian && Type.BYTES_PER_ELEMENT>1) swap(out,Type.BYTES_PER_ELEMENT);
  return new Type(out.buffer);
}
function swap(bytes,size) {
  for (let i=0;i<bytes.length;i+=size) bytes.subarray(i,i+size).reverse();
}
function finiteValues(list,name) {
  for (let i=0;i<list.length;i++) if (!(Math.abs(list[i])<=limits.metres)) bad('number',name);
  return list;
}

function hierarchy(parents,count) {
  if (!Array.isArray(parents) || parents.length!==count) bad('skeleton');
  parents.forEach((p,i)=>{ if (!whole(p,-1,count-1) || p>=i) bad('skeleton'); });
  return Int16Array.from(parents);
}

function character(row,frames,index,budget) {
  const count=Array.isArray(row?.joints)?row.joints.length:0;
  if (!whole(count,1,limits.joints)) bad('joints');
  budget.samples+=frames*count;
  if (budget.samples>limits.samples) bad('size','too many samples');
  const joints=row.joints.map((name,i)=>plainName(name,'joint '+i));
  const rest=Array.isArray(row.rest) && row.rest.length===count && row.rest.every(v=>vector(v,3))?Float32Array.from(row.rest.flat()):null;
  return {
    name:plainName(row.name), index, joints, parents:hierarchy(row.parents,count), count, rest,
    offsets:block(row.positions,Int16Array,frames*count*3,'positions'),
    origins:finiteValues(block(row.origins,Float32Array,frames*3,'origins'),'origins'),
    world:null,
    contacts:row.contacts==null?null:block(row.contacts,Uint8Array,frames,'contacts'), chains:chainsOf(row.chains,frames,budget),
    skeleton:/^[A-Za-z0-9_.-]{1,48}$/.test(row.skeleton)?row.skeleton:'',
    sourceSha256:/^[a-f0-9]{64}$/.test(row.sourceSha256)?row.sourceSha256:''
  };
}

// Hair, capes, tails, straps: a row of points that hangs on the figure. Rows of one cloth lie side by side by `column`.
function chainsOf(rows,frames,budget) {
  const out=[];
  for (const row of Array.isArray(rows)?rows.slice(0,limits.chains):[]) {
    if (!whole(row?.points,2,limits.links) || !(finite(row.radius) && row.radius>=0 && row.radius<=1)) bad('chain');
    budget.samples+=frames*row.points;
    if (budget.samples>limits.samples) bad('size','too many samples');
    out.push({name:plainName(row.name),kind:plainName(row.kind),points:row.points,radius:row.radius,cloth:row.cloth==null?'':plainName(String(row.cloth)),
      column:whole(row.column,0,1e4)?row.column:0,offsets:block(row.positions,Int16Array,frames*row.points*3,'chain')});
  }
  return out;
}

const shapes={box:3,sphere:1,cylinder:2};
function shapeOf(raw) {
  const type=raw?.type;
  if (type==='points') {
    const flat=Array.isArray(raw.points)?(Array.isArray(raw.points[0])?raw.points.flat():raw.points):[];
    if (!flat.length || flat.length%3 || flat.length>limits.points*3 || !flat.every(finite)) bad('shape');
    // With faces the points are a closed shell (a ring, a hull) and are drawn as one. Without, they are a cloud of dots.
    let faces=null;
    if (raw.faces!=null) {
      const list=Array.isArray(raw.faces)?raw.faces:[], count=flat.length/3;
      if (!list.length || list.length%3 || list.length>limits.faces*3 || !list.every(n=>whole(n,0,count-1))) bad('shape');
      faces=Uint16Array.from(list);
    }
    return {type,size:[],points:Float32Array.from(flat),faces};
  }
  const n=Object.hasOwn(shapes,type)?shapes[type]:0;
  const size=Array.isArray(raw?.size)?raw.size:[raw?.size];
  if (!n || size.length<n || !size.slice(0,n).every(v=>finite(v) && v>=0)) bad('shape');
  return {type,size:size.slice(0,n)};
}

function thing(row,frames) {
  const positions=finiteValues(block(row?.positions,Float32Array,frames*3,'object'),'object');
  const rotations=row.rotations==null?null:finiteValues(block(row.rotations,Float32Array,frames*4,'object'),'object');
  if (rotations) for (let i=0;i<rotations.length;i+=4) {
    const n=Math.hypot(rotations[i],rotations[i+1],rotations[i+2],rotations[i+3]);
    if (!(n>1e-4)) bad('number','rotation');
    for (let k=0;k<4;k++) rotations[i+k]/=n;
  }
  return {name:plainName(row.name), part:plainName(row.part), kind:plainName(row.kind), still:row.static===true, shape:shapeOf(row.shape), positions, rotations};
}

function cameraOf(row,frames) {
  const keys=(Array.isArray(row?.keys)?row.keys:[]).slice(0,limits.keys)
    .filter(k=>whole(k?.frame,0,frames-1) && vector(k.position,3) && vector(k.lookAt,3))
    .map(k=>({frame:k.frame,position:k.position.slice(),lookAt:k.lookAt.slice(),fov:finite(k.fov) && k.fov>=5 && k.fov<=140?k.fov:35}))
    .sort((a,b)=>a.frame-b.frame);
  return keys.length?{name:plainName(row.name),keys}:null;
}

export const markKinds=Object.freeze(['key','warning','review','seam','event','takeoff','landing','contact']);
function markOf(row,frames,step,people) {
  if (!whole(row?.frame,0,frames-1)) return null;
  const end=whole(row.endFrame,row.frame+1,frames)?row.endFrame:row.frame+1;
  return {frame:row.frame,end,kind:markKinds.includes(row.kind)?row.kind:'event',label:plainName(row.label,'',limits.sentence),code:/^[a-z_]{1,40}$/.test(row.code)?row.code:'',
    sourceFrame:whole(row.sourceFrame,0,limits.frames*16)?row.sourceFrame:row.frame*step,
    character:whole(row.character,0,people-1)?row.character:null,joint:plainName(row.joint)};
}

// Accepts the text of the viewer file or its parsed form. Throws a StageDataError and shows nothing half read.
export function parseView(input) {
  if (typeof input==='string' && input.length>limits.bytes) bad('size');
  let data=input;
  if (typeof input==='string') { try { data=JSON.parse(input); } catch { bad('json'); } }
  if (!data || typeof data!=='object' || data.schema!==viewSchema) bad('schema');
  const {fps,frames}=data;
  if (!(typeof fps==='number' && fps>=1 && fps<=limits.fps)) bad('fps');
  if (!whole(frames,1,limits.frames)) bad('frames');
  const people=Array.isArray(data.characters)?data.characters:[], things=Array.isArray(data.objects)?data.objects:[];
  if (!people.length || people.length>limits.characters) bad('characters');
  if (things.length>limits.objects) bad('objects');
  const step=whole(data.step,1,64)?data.step:1, budget={samples:0};
  const characters=people.map((row,i)=>character(row,frames,i,budget));
  return {
    fps, frames, step, sourceFrames:whole(data.sourceFrames,1,limits.frames*64)?data.sourceFrames:frames*step, characters,
    objects:things.map(row=>thing(row,frames)),
    cameras:(Array.isArray(data.cameras)?data.cameras:[]).slice(0,limits.cameras).map(row=>cameraOf(row,frames)).filter(Boolean),
    marks:(Array.isArray(data.marks)?data.marks:[]).slice(0,limits.marks)
      .map(row=>markOf(row,frames,step,characters.length)).filter(Boolean).sort((a,b)=>a.frame-b.frame)
  };
}

// ---- motion.npz: a zip with one .npy file per array ---------------------------------------------------------------

const hands=side=>['Thumb1','Thumb2','Thumb3','ThumbEnd',...['Index','Middle','Ring','Pinky'].flatMap(f=>['1','2','3','4','End'].map(n=>f+n))]
  .map(n=>side+'Hand'+n);
const arm=side=>['Shoulder','Arm','ForeArm','Hand'].map(n=>side+n);
const leg=side=>['Leg','Shin','Foot','ToeBase'].map(n=>side+n);
const chain=(start,links)=>links.map(link=>start+link);
// One hand below the wrist `w`: a thumb of four joints and four fingers of five.
const handParents=w=>[w,...chain(w,[1,2,3]),...[0,1,2,3].flatMap(f=>[w,...chain(w,[5,6,7,8].map(n=>n+f*5))])];
const spine=['Hips','Spine1','Spine2','Chest','Neck1','Neck2','Head'];
const robot=side=>['hip_pitch','hip_roll','hip_yaw','knee','ankle_pitch','ankle_roll'].map(n=>side+'_'+n+'_skel').concat(side+'_toe_base');
const robotArm=side=>['shoulder_pitch','shoulder_roll','shoulder_yaw','elbow','wrist_roll','wrist_pitch','wrist_yaw','hand_roll'].map(n=>side+'_'+n+'_skel');
// The four skeletons a motion file can have. It stores positions only, the joint order is fixed by the count.
export const skeletons={
  77:{id:'somaskel77',joints:[...spine,'HeadEnd','Jaw','LeftEye','RightEye',...arm('Left'),...hands('Left'),...arm('Right'),...hands('Right'),
    ...leg('Left'),'LeftToeEnd',...leg('Right'),'RightToeEnd'],
  parents:[-1,0,1,2,3,4,5,6,6,6,6, 3,11,12,13,...handParents(14), 3,39,40,41,...handParents(42), 0,67,68,69,70, 0,72,73,74,75]},
  30:{id:'somaskel30',joints:[...spine,'Jaw','LeftEye','RightEye',...arm('Left'),'LeftHandThumbEnd','LeftHandMiddleEnd',
    ...arm('Right'),'RightHandThumbEnd','RightHandMiddleEnd',...leg('Left'),...leg('Right')],
  parents:[-1,0,1,2,3,4,5,6,6,6, 3,10,11,12,13,13, 3,16,17,18,19,19, 0,22,23,24, 0,26,27,28]},
  22:{id:'smplx22',joints:['pelvis','left_hip','right_hip','spine1','left_knee','right_knee','spine2','left_ankle','right_ankle','spine3',
    'left_foot','right_foot','neck','left_collar','right_collar','head','left_shoulder','right_shoulder','left_elbow','right_elbow','left_wrist','right_wrist'],
  parents:[-1,0,0,0,1,2,3,4,5,6,7,8,9,9,9,12,13,14,16,17,18,19]},
  34:{id:'g1skel34',joints:['pelvis_skel',...robot('left'),...robot('right'),'waist_yaw_skel','waist_roll_skel','waist_pitch_skel',
    ...robotArm('left'),...robotArm('right')],
  parents:[-1,0,1,2,3,4,5,6,0,8,9,10,11,12,13,0,15,16,17,18,19,20,21,22,23,24,17,26,27,28,29,30,31,32]}
};

Object.values(skeletons).forEach(s=>{ Object.freeze(s.joints); Object.freeze(s.parents); Object.freeze(s); });
Object.freeze(skeletons);

const wanted=new Set(['posed_joints.npy','foot_contacts.npy']);
async function zipEntries(buffer) {
  const view=new DataView(buffer), size=buffer.byteLength, found=new Map();
  let end=size-22;
  while (end>=0 && end>size-66000 && view.getUint32(end,true)!==0x06054b50) end--;
  if (end<0 || view.getUint32(end,true)!==0x06054b50) bad('zip');
  const total=view.getUint16(end+10,true);
  let at=view.getUint32(end+16,true);
  for (let i=0;i<total && i<256;i++) {
    if (at+46>size || view.getUint32(at,true)!==0x02014b50) bad('zip');
    const method=view.getUint16(at+10,true), packed=view.getUint32(at+20,true), plain=view.getUint32(at+24,true);
    const nameLength=view.getUint16(at+28,true), start=view.getUint32(at+42,true);
    if (at+46+nameLength>size) bad('zip');
    const name=String.fromCharCode(...new Uint8Array(buffer,at+46,Math.min(nameLength,128)));
    at+=46+nameLength+view.getUint16(at+30,true)+view.getUint16(at+32,true);
    if (!wanted.has(name)) continue;
    if (start+30>size || view.getUint32(start,true)!==0x04034b50 || plain>limits.bytes*2) bad('zip');
    const from=start+30+view.getUint16(start+26,true)+view.getUint16(start+28,true);
    if (from+packed>size) bad('zip');
    const bytes=new Uint8Array(buffer,from,packed);
    if (method===0 && packed===plain) found.set(name,bytes.slice());
    else if (method===8) found.set(name,await inflate(bytes,plain));
    else bad('zip','method');
  }
  return found;
}
async function inflate(bytes,size) {
  const stream=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  const out=new Uint8Array(size);
  let at=0;
  for (;;) {
    const {value,done}=await stream.read().catch(()=>bad('zip'));
    if (done) break;
    if (at+value.length>size) { stream.cancel().catch(()=>{}); bad('zip','size'); }
    out.set(value,at);
    at+=value.length;
  }
  if (at!==size) bad('zip','size');
  return out;
}

const arrays={'<f4':Float32Array,'<f8':Float64Array,'|b1':Uint8Array,'|u1':Uint8Array,'|i1':Int8Array,'<i4':Int32Array};
export function readNpy(bytes) {
  if (bytes.length<12 || bytes[0]!==0x93 || String.fromCharCode(...bytes.subarray(1,6))!=='NUMPY') bad('npy');
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength), long=bytes[6]>=2;
  const length=long?view.getUint32(8,true):view.getUint16(8,true), start=(long?12:10)+length;
  if (length>4096 || start>bytes.length) bad('npy');
  const head=String.fromCharCode(...bytes.subarray(long?12:10,start));
  const type=/'descr':\s*'([^']{2,4})'/.exec(head)?.[1], shape=/'shape':\s*\(([\d,\s]*)\)/.exec(head)?.[1];
  if (!Object.hasOwn(arrays,type) || shape===undefined || !/'fortran_order':\s*False/.test(head)) bad('npy');
  const dims=shape.split(',').map(s=>s.trim()).filter(Boolean).map(Number), Type=arrays[type];
  const count=dims.reduce((n,d)=>n*d,1);
  if (!dims.every(d=>whole(d,1,1e8)) || !whole(count,1,1e8) || bytes.length-start!==count*Type.BYTES_PER_ELEMENT) bad('npy');
  const body=bytes.slice(start);
  if (!littleEndian && Type.BYTES_PER_ELEMENT>1) swap(body,Type.BYTES_PER_ELEMENT);
  return {shape:dims,values:new Type(body.buffer)};
}

// Contact columns: 4 = heel and toe of each foot, 6 = ankle, toe base and toe tip of each foot. Left first.
const contactColumns={4:[1,2,4,8],6:[1,2,2,4,8,8]};
function contactMask(entry,frames) {
  if (!entry) return null;
  const {shape:[rows,columns],values}=entry, bits=contactColumns[columns];
  if (entry.shape.length!==2 || rows!==frames || !bits) return null;
  const mask=new Uint8Array(frames);
  for (let f=0;f<frames;f++) for (let c=0;c<columns;c++) if (values[f*columns+c]>.5) mask[f]|=bits[c];
  return mask;
}

export async function parseMotion(buffer,{fps=30,name='',sha256=''}={}) {
  if (!(buffer instanceof ArrayBuffer) || !buffer.byteLength || buffer.byteLength>limits.bytes*2) bad('size');
  if (!(fps>=1 && fps<=limits.fps)) bad('fps');
  const files=await zipEntries(buffer), raw=files.get('posed_joints.npy');
  if (!raw) bad('motion','no joint positions');
  const {shape,values}=readNpy(raw), [frames,count,axes]=shape, skeleton=skeletons[count];
  if (shape.length!==3 || axes!==3 || !skeleton || !whole(frames,1,limits.frames)) bad('skeleton');
  if (frames*count>limits.samples) bad('size');
  const contacts=files.get('foot_contacts.npy');
  return {fps,frames,step:1,sourceFrames:frames,objects:[],cameras:[],marks:[],characters:[{
    name:plainName(name),index:0,joints:skeleton.joints,parents:Int16Array.from(skeleton.parents),count,rest:null,
    world:finiteValues(values instanceof Float32Array?values:Float32Array.from(values),'positions'),offsets:null,origins:null,
    contacts:contacts?contactMask(readNpy(contacts),frames):null,skeleton:skeleton.id,sourceSha256:sha256
  }]};
}

// ---- samples -----------------------------------------------------------------------------------------------------

// A row of a timeline (a figure, its chains, a thing) only exists while its layer runs: `shown` is [first, end) and its lists hold
// just those frames. Everything else is there for the whole take.
export const present=(row,frame)=>!row.shown || frame>=row.shown[0] && frame<row.shown[1];
const lengthOf=(row,frames)=>row.shown?row.shown[1]-row.shown[0]:frames;
export const rowAt=(row,frames,time)=>Math.min(lengthOf(row,frames)-1,Math.max(0,time-(row.shown?row.shown[0]:0)));

function pose(person,frame,out) {
  const n=person.count*3, from=frame*n;
  if (person.world) { for (let i=0;i<n;i++) out[i]=person.world[from+i]; return out; }
  const {offsets,origins}=person, x=origins[frame*3], y=origins[frame*3+1], z=origins[frame*3+2];
  for (let i=0;i<n;i+=3) {
    out[i]=x+offsets[from+i]*.001;
    out[i+1]=y+offsets[from+i+1]*.001;
    out[i+2]=z+offsets[from+i+2]*.001;
  }
  return out;
}

// Joint positions in metres at any moment. Between two frames they are mixed, on a frame they are exact.
export function samplePose(person,frames,time,out=new Float32Array(person.count*3),scratch=null) {
  const last=lengthOf(person,frames)-1, t=rowAt(person,frames,time), a=Math.floor(t), mix=t-a;
  pose(person,a,out);
  if (mix<1e-4 || a===last) return out;
  const next=pose(person,a+1,scratch || new Float32Array(out.length));
  for (let i=0;i<out.length;i++) out[i]+=(next[i]-out[i])*mix;
  return out;
}

// One joint on one frame of the clock.
export function jointAt(person,frames,frame,joint,out=[0,0,0]) {
  const f=Math.round(rowAt(person,frames,frame)), o=(f*person.count+joint)*3;
  for (let k=0;k<3;k++) out[k]=person.world?person.world[o+k]:person.origins[f*3+k]+person.offsets[o+k]*.001;
  return out;
}

// Points of a chain in metres. They are stored relative to the origin of their character, like its joints.
export function sampleChain(person,chain,frames,time,out=new Float32Array(chain.points*3)) {
  const last=lengthOf(person,frames)-1, t=rowAt(person,frames,time), a=Math.floor(t), b=Math.min(last,a+1), mix=t-a, n=chain.points*3, {offsets}=chain, {origins}=person;
  for (let i=0;i<n;i++) {
    const k=i%3, x=(origins?origins[a*3+k]:0)+offsets[a*n+i]*.001, y=(origins?origins[b*3+k]:0)+offsets[b*n+i]*.001;
    out[i]=x+(y-x)*mix;
  }
  return out;
}

export function sampleThing(item,frames,time,out) {
  const last=lengthOf(item,frames)-1, t=item.still?0:rowAt(item,frames,time), a=Math.floor(t), b=Math.min(last,a+1), mix=t-a;
  const {positions:p,rotations:q}=item;
  for (let i=0;i<3;i++) out.position[i]=p[a*3+i]+(p[b*3+i]-p[a*3+i])*mix;
  if (!q) { out.rotation.fill(0); out.rotation[3]=1; return out; }
  let dot=0;
  for (let i=0;i<4;i++) dot+=q[a*4+i]*q[b*4+i];
  const sign=dot<0?-1:1;
  let length=0;
  for (let i=0;i<4;i++) { out.rotation[i]=q[a*4+i]*(1-mix)+q[b*4+i]*mix*sign; length+=out.rotation[i]**2; }
  length=Math.sqrt(length)||1;
  for (let i=0;i<4;i++) out.rotation[i]/=length;
  return out;
}

export function sampleCamera(camera,time) {
  const {keys}=camera;
  let i=0;
  while (i<keys.length-1 && keys[i+1].frame<=time) i++;
  const a=keys[i], b=keys[Math.min(keys.length-1,i+1)];
  const mix=b.frame>a.frame?Math.min(1,Math.max(0,(time-a.frame)/(b.frame-a.frame))):0;
  const blend=(x,y)=>x.map((v,k)=>v+(y[k]-v)*mix);
  return {position:blend(a.position,b.position),lookAt:blend(a.lookAt,b.lookAt),fov:a.fov+(b.fov-a.fov)*mix};
}

// The space the whole take needs. It frames the first view and sizes the ground.
export function sceneBounds(scene) {
  const min=[Infinity,Infinity,Infinity], max=[-Infinity,-Infinity,-Infinity];
  const add=(x,y,z,r=0)=>{ [x,y,z].forEach((v,i)=>{ if (v-r<min[i]) min[i]=v-r; if (v+r>max[i]) max[i]=v+r; }); };
  for (const person of scene.characters) {
    const at=new Float32Array(person.count*3), long=lengthOf(person,scene.frames), every=Math.max(1,Math.floor(long/240));
    for (let f=0;f<long;f+=every) {
      pose(person,f,at);
      for (let i=0;i<at.length;i+=3) add(at[i],at[i+1],at[i+2]);
    }
  }
  return {min,max};
}

// Several takes on one clock, each at its own moment: what a timeline shows. A figure and its things are only there while
// their layer runs. Performers that follow each other share a seat (name and colour), those on screen together do not.
// layers: [{scene, atFrame, fromFrame, frames}], everything counted at `fps`.
export function combine(layers,{fps,frames}) {
  if (!whole(frames,1,limits.frames)) bad('frames');
  const characters=[], objects=[], marks=[], seats=[];
  let samples=0;
  for (const {scene,atFrame,fromFrame,frames:length} of [...layers].sort((a,b)=>a.atFrame-b.atFrame)) {
    const start=Math.max(0,atFrame), end=Math.min(frames,atFrame+length), long=end-start, rate=scene.fps/fps;
    if (long<1) continue;
    const moment=i=>(start+i-atFrame+fromFrame)*rate, shown=[start,end];
    for (const person of scene.characters) {
      samples+=long*person.count;
      if (samples>limits.samples) bad('size');
      const part=person.count*3, world=new Float32Array(long*part), contacts=person.contacts?new Uint8Array(long):null, scratch=new Float32Array(part);
      for (let i=0;i<long;i++) {
        samplePose(person,scene.frames,moment(i),world.subarray(i*part,(i+1)*part),scratch);
        if (contacts) contacts[i]=person.contacts[Math.min(scene.frames-1,Math.round(moment(i)))];
      }
      const chains=(person.chains || []).map(chain=>{
        const n=chain.points*3, fixed=new Int16Array(long*n), at=new Float32Array(n);
        for (let i=0;i<long;i++) { sampleChain(person,chain,scene.frames,moment(i),at); for (let k=0;k<n;k++) fixed[i*n+k]=Math.max(-32768,Math.min(32767,Math.round(at[k]*1000))); }
        return {...chain,offsets:fixed};
      });
      let seat=seats.findIndex(until=>until<=start);
      if (seat<0) seat=seats.length;
      seats[seat]=end;
      characters.push({...person,index:characters.length,seat,world,offsets:null,origins:null,contacts,chains,shown});
    }
    for (const thing of scene.objects) {
      const positions=new Float32Array(long*3), rotations=new Float32Array(long*4), at={position:new Float32Array(3),rotation:new Float32Array(4)};
      for (let i=0;i<long;i++) { sampleThing(thing,scene.frames,moment(i),at); positions.set(at.position,i*3); rotations.set(at.rotation,i*4); }
      objects.push({...thing,positions,rotations,shown});
    }
    for (const mark of scene.marks) {
      const f=Math.round(mark.frame/rate)-fromFrame+atFrame;
      if (f>=start && f<end) marks.push({...mark,frame:f,end:f+1,sourceFrame:f,character:null});
    }
  }
  if (!characters.length || characters.length>limits.layered) bad('characters');
  if (objects.length>limits.props) bad('objects');
  return {fps,frames,step:1,sourceFrames:frames,characters,objects,cameras:[],marks:marks.sort((a,b)=>a.frame-b.frame)};
}
