// Small vector, quaternion and matrix helpers of the 3D player. Y is up, distances are metres, matrices are column major.

export const clamp=(v,lo,hi)=>v<lo?lo:v>hi?hi:v;
export const mix=(a,b,t)=>a+(b-a)*t;
export const smooth=(lo,hi,v)=>{ const t=clamp((v-lo)/(hi-lo),0,1); return t*t*(3-2*t); };

export const add=(a,b)=>[a[0]+b[0],a[1]+b[1],a[2]+b[2]];
export const sub=(a,b)=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]];
export const scale=(a,s)=>[a[0]*s,a[1]*s,a[2]*s];
export const madd=(a,b,s)=>[a[0]+b[0]*s,a[1]+b[1]*s,a[2]+b[2]*s];
export const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
export const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
export const length=a=>Math.hypot(a[0],a[1],a[2]);
export const lerp=(a,b,t)=>[mix(a[0],b[0],t),mix(a[1],b[1],t),mix(a[2],b[2],t)];
export function normal(a,fallback=[0,1,0]) {
  const n=length(a);
  return n>1e-9?[a[0]/n,a[1]/n,a[2]/n]:fallback.slice();
}
// The part of `a` that is perpendicular to the unit vector `axis`. Not normalised: its length says how much to trust it.
export const reject=(a,axis)=>madd(a,axis,-dot(a,axis));

// An orthonormal frame [x,y,z] with a fixed y and an x as close as possible to `x`.
export function frameY(y,x,fallback=[1,0,0]) {
  const Y=normal(y);
  let X=reject(x,Y);
  if (length(X)<1e-5) X=reject(fallback,Y);
  if (length(X)<1e-5) X=reject(Math.abs(Y[0])<.8?[1,0,0]:[0,0,1],Y);
  X=normal(X);
  return [X,Y,cross(X,Y)];
}

// Quaternion [x,y,z,w] of a frame whose columns are the axes.
export function quatOfFrame([x,y,z]) {
  const t=x[0]+y[1]+z[2];
  let q;
  if (t>0) {
    const s=Math.sqrt(t+1)*2;
    q=[(y[2]-z[1])/s,(z[0]-x[2])/s,(x[1]-y[0])/s,s/4];
  } else if (x[0]>y[1] && x[0]>z[2]) {
    const s=Math.sqrt(1+x[0]-y[1]-z[2])*2;
    q=[s/4,(y[0]+x[1])/s,(z[0]+x[2])/s,(y[2]-z[1])/s];
  } else if (y[1]>z[2]) {
    const s=Math.sqrt(1+y[1]-x[0]-z[2])*2;
    q=[(y[0]+x[1])/s,s/4,(z[1]+y[2])/s,(z[0]-x[2])/s];
  } else {
    const s=Math.sqrt(1+z[2]-x[0]-y[1])*2;
    q=[(z[0]+x[2])/s,(z[1]+y[2])/s,s/4,(x[1]-y[0])/s];
  }
  const n=Math.hypot(...q);
  return q.map(v=>v/n);
}
export const conjugate=q=>[-q[0],-q[1],-q[2],q[3]];
export const quatMul=(a,b)=>[
  a[3]*b[0]+a[0]*b[3]+a[1]*b[2]-a[2]*b[1],
  a[3]*b[1]-a[0]*b[2]+a[1]*b[3]+a[2]*b[0],
  a[3]*b[2]+a[0]*b[1]-a[1]*b[0]+a[2]*b[3],
  a[3]*b[3]-a[0]*b[0]-a[1]*b[1]-a[2]*b[2]];
export function rotate(q,v) {
  const t=scale(cross(q,v),2);
  return add(madd(v,t,q[3]),cross(q,t));
}

// ---- camera ------------------------------------------------------------------------------------------------------

export function perspective(fov,aspect,near,far,out=new Float32Array(16)) {
  const f=1/Math.tan(fov*Math.PI/360);
  out.fill(0);
  out[0]=f/aspect; out[5]=f; out[10]=(far+near)/(near-far); out[11]=-1; out[14]=2*far*near/(near-far);
  return out;
}
export function orthographic(half,depth,out=new Float32Array(16)) {
  out.fill(0);
  out[0]=1/half; out[5]=1/half; out[10]=-2/depth; out[14]=-1; out[15]=1;
  return out;
}
export function lookAt(eye,target,up=[0,1,0],out=new Float32Array(16)) {
  const z=normal(sub(eye,target),[0,0,1]);
  let x=cross(up,z);
  if (length(x)<1e-5) x=cross([0,0,-1],z);
  x=normal(x,[1,0,0]);
  const y=cross(z,x);
  for (let i=0;i<3;i++) { out[i*4]=x[i]; out[i*4+1]=y[i]; out[i*4+2]=z[i]; out[i*4+3]=0; }
  out[12]=-dot(x,eye); out[13]=-dot(y,eye); out[14]=-dot(z,eye); out[15]=1;
  return out;
}
export function multiply(a,b,out=new Float32Array(16)) {
  for (let c=0;c<4;c++) for (let r=0;r<4;r++) {
    out[c*4+r]=a[r]*b[c*4]+a[4+r]*b[c*4+1]+a[8+r]*b[c*4+2]+a[12+r]*b[c*4+3];
  }
  return out;
}
// Position on the picture in 0..1 (y down) and the depth in front of the eye, or null behind it.
export function project(matrix,p) {
  const w=matrix[3]*p[0]+matrix[7]*p[1]+matrix[11]*p[2]+matrix[15];
  if (w<=1e-4) return null;
  const x=(matrix[0]*p[0]+matrix[4]*p[1]+matrix[8]*p[2]+matrix[12])/w, y=(matrix[1]*p[0]+matrix[5]*p[1]+matrix[9]*p[2]+matrix[13])/w;
  return {x:(x+1)/2,y:(1-y)/2,w};
}

// yaw 0 looks at the front of someone who faces +Z, positive yaw walks round to their left side.
export function orbitEye({target,yaw,pitch,distance}) {
  const c=Math.cos(pitch);
  return [target[0]+Math.sin(yaw)*c*distance,target[1]+Math.sin(pitch)*distance,target[2]+Math.cos(yaw)*c*distance];
}
export const turn=angle=>Math.atan2(Math.sin(angle),Math.cos(angle));

// How far away the camera has to stand so that this much height and width fits, seen from this pitch.
export function fitDistance({tall,wide},fov,aspect,pitch=0) {
  const half=Math.tan(fov*Math.PI/360), above=Math.abs(Math.sin(pitch)), up=tall*Math.cos(pitch)+wide*above;
  return Math.max(up/half,wide/(half*aspect))+Math.min(wide,tall*2)*.42;
}
