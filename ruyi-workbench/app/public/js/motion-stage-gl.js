// Draws one moment of the 3D player with WebGL 2: figures, bones, things, ground, shadows, trails and ghosts.
// It knows nothing about files, frames or buttons. Everything it owns on the graphics card is freed by dispose().
import { boneCount } from './motion-stage-body.js';
import { lookAt, orthographic, multiply, madd, sub, cross, normal } from './motion-stage-math.js';

const shadowSize=2048;
const head='#version 300 es\nprecision highp float;\nprecision highp int;\nprecision highp sampler2DShadow;\n';
const skin=`
uniform vec4 uBones[${boneCount*2}];
layout(location=0) in vec3 aPoint;
layout(location=1) in vec3 aNormal;
layout(location=2) in vec4 aIndex;
layout(location=3) in vec4 aWeight;
layout(location=4) in vec2 aSkin;
void skin(out vec3 p,out vec3 n) {
  vec4 r=vec4(0.),d=vec4(0.),lead=uBones[int(aIndex.x)*2];
  for (int i=0;i<4;i++) {
    float w=aWeight[i];
    if (w<=0.) continue;
    int b=int(aIndex[i])*2;
    vec4 q=uBones[b];
    if (dot(q,lead)<0.) w=-w;
    r+=w*q;
    d+=w*uBones[b+1];
  }
  float l=max(length(r),1e-6);
  r/=l; d/=l;
  p=aPoint+2.*cross(r.xyz,cross(r.xyz,aPoint)+r.w*aPoint)+2.*(r.w*d.xyz-d.w*r.xyz+cross(r.xyz,d.xyz));
  n=aNormal+2.*cross(r.xyz,cross(r.xyz,aNormal)+r.w*aNormal);
}`;
const light=`
uniform vec3 uEye,uSun,uSunTint,uSky,uEarth;
uniform mat4 uShadow;
uniform sampler2DShadow uShadowMap;
uniform float uGround;
float sunlight(vec3 p,vec3 n) {
  vec4 q=uShadow*vec4(p+n*.012,1.);
  vec3 c=q.xyz*.5+.5;
  if (c.x<=0. || c.x>=1. || c.y<=0. || c.y>=1. || c.z>=1.) return 1.;
  float s=0.,t=1.6/${shadowSize}.;
  for (int x=-1;x<=1;x++) for (int y=-1;y<=1;y++) s+=texture(uShadowMap,vec3(c.xy+vec2(x,y)*t,c.z-.0009));
  return s/9.;
}
vec3 lit(vec3 base,vec3 n,vec3 p,float open,float gloss) {
  vec3 v=normalize(uEye-p);
  float facing=dot(n,uSun), direct=clamp((facing+.18)/1.18,0.,1.);
  direct*=mix(1.,sunlight(p,n),smoothstep(-.1,.25,facing));
  float low=smoothstep(0.,.5,p.y-uGround);
  float around=open*mix(mix(.62,1.,low),1.,clamp(n.y,0.,1.));
  vec3 ambient=mix(uEarth,uSky,n.y*.5+.5)*around;
  float front=max(dot(n,v),0.);
  vec3 h=normalize(uSun+v);
  float power=mix(14.,120.,gloss), spec=pow(max(dot(n,h),0.),power)*mix(.10,.55,gloss)*direct;
  float rim=pow(1.-front,3.5)*around;
  return base*(ambient+uSunTint*direct+front*.10*around)+spec*uSunTint+rim*uSky*.32;
}
vec3 display(vec3 c) { return pow(clamp(c/(1.+max(max(c.r,c.g),c.b)*.18),0.,1.),vec3(1./2.2)); }`;

const onlyDepth=head+'out vec4 c; void main() { c=vec4(1.); }';
const sources={
  body:[head+skin+`
uniform mat4 uCamera;
out vec3 vPoint,vNormal,vRest;
out vec2 vSkin;
uniform float uChange[${boneCount}];
out float vChange;
void main() {
  skin(vPoint,vNormal); vRest=aPoint; vSkin=aSkin;
  vChange=0.;
  for (int i=0;i<4;i++) if (aWeight[i]>0.) vChange+=aWeight[i]*uChange[int(aIndex[i])];
  gl_Position=uCamera*vec4(vPoint,1.);
}`,
  head+light+`
in vec3 vPoint,vNormal,vRest;
in vec2 vSkin;
in float vChange;
uniform float uContrast;
uniform vec3 uTint,uLegs,uShoe,uGlove,uLeft,uRight,uFace,uWaist;
uniform vec3 uWrist[2],uArm[2],uFaceAt;
uniform float uAnkle,uSize,uGhost,uMarkSides;
out vec4 color;
float edge(float d) { float w=max(fwidth(d),1e-5); return smoothstep(-w,w,d); }
void main() {
  vec3 n=normalize(vNormal);
  if (uGhost>0.) {
    float f=pow(1.-abs(dot(n,normalize(uEye-vPoint))),1.6);
    float a=uGhost*mix(.22,.95,f);
    color=vec4(uTint*a,a);
    return;
  }
  int s=vRest.x>0.?0:1;
  float along=dot(vRest-uWrist[s],uArm[s])/uSize, up=(vRest.y-uAnkle)/uSize, reach=abs(vRest.x)/uSize;
  float shoe=edge(.034-up+.10*max(0.,(vRest.z-uFaceAt.z)/uSize+.11)), glove=vSkin.y>.5?edge(along+.012):0.;
  float bandArm=edge(.016-abs(along+.052))*step(.42,reach), bandLeg=edge(.013-abs(up-.082));
  vec3 e=(vRest-uFaceAt)/uSize;
  float waist=vRest.y-uWaist.x-.03*uSize*cos(vRest.x/uSize*9.), legs=edge(-waist)*step(reach,.36);
  float visor=edge(1.-length(vec2(e.x/.053,e.y/.0205)))*step(-.075,e.z);
  vec3 side=s==0?uLeft:uRight;
  vec3 base=mix(uTint,uLegs,legs);
  base=mix(base,uLegs*.72,edge(.006*uSize-abs(waist))*step(reach,.36));
  base=mix(base,side,max(bandArm,bandLeg)*uMarkSides);
  base=mix(base,uShoe,shoe);
  base=mix(base,uGlove,glove);
  base=mix(base,uFace,visor);
  float gloss=mix(.16,.85,visor)+shoe*.12;
  color=vec4(display(lit(base,n,vPoint,mix(.30,1.,vSkin.x),gloss)),1.);
  if (uContrast!=0.) {
    float ink=smoothstep(.12,.75,vChange);
    float amount=uContrast>0.?mix(.78,.08,ink):mix(.43,.98,ink);
    color.rgb=vec3(amount)*(.84+.16*max(dot(n,uSun),0.));
  }
}`],
  bodyDepth:[head+skin+`uniform mat4 uCamera; void main() { vec3 p,n; skin(p,n); gl_Position=uCamera*vec4(p,1.); }`,onlyDepth],
  rod:[head+`
layout(location=0) in vec4 aShape;
layout(location=1) in vec4 aFrom;
layout(location=2) in vec4 aTo;
layout(location=3) in vec4 aColor;
uniform mat4 uCamera;
out vec3 vPoint,vNormal;
out vec4 vColor;
void main() {
  vec3 axis=aTo.xyz-aFrom.xyz;
  float l=length(axis);
  vec3 y=l>1e-6?axis/l:vec3(0.,1.,0.), x=normalize(cross(abs(y.y)<.9?vec3(0.,1.,0.):vec3(1.,0.,0.),y)), z=cross(x,y);
  vNormal=x*aShape.x+y*aShape.y+z*aShape.z;
  vPoint=mix(aFrom.xyz,aTo.xyz,aShape.w)+vNormal*mix(aFrom.w,aTo.w,aShape.w);
  vColor=aColor;
  gl_Position=uCamera*vec4(vPoint,1.);
}`,head+light+`
in vec3 vPoint,vNormal;
in vec4 vColor;
out vec4 color;
void main() { vec3 n=normalize(vNormal); color=vec4(display(lit(vColor.rgb,n,vPoint,1.,.35)),1.)*vColor.a; }`],
  thing:[head+`
layout(location=0) in vec3 aPoint;
layout(location=1) in vec3 aNormal;
uniform mat4 uCamera;
uniform vec4 uTurn;
uniform vec3 uAt,uScale;
out vec3 vPoint,vNormal,vLocal;
vec3 spin(vec3 v) { return v+2.*cross(uTurn.xyz,cross(uTurn.xyz,v)+uTurn.w*v); }
void main() {
  vLocal=aPoint;
  vPoint=spin(aPoint*uScale)+uAt;
  vNormal=spin(normalize(aNormal/max(uScale,vec3(1e-4))));
  gl_Position=uCamera*vec4(vPoint,1.);
}`,head+light+`
in vec3 vPoint,vNormal,vLocal;
uniform vec3 uTint,uScale;
uniform float uEdges,uSolid;
out vec4 color;
void main() {
  vec3 n=normalize(vNormal), away=(.5-abs(vLocal))*uScale;
  // Three distances to the box edges: the second smallest says how near an edge line is.
  float a=min(min(max(away.x,away.y),max(away.y,away.z)),max(away.x,away.z)), w=max(fwidth(a),1e-5);
  float line=uEdges*(1.-smoothstep(w*.6,w*1.8,a));
  vec3 base=mix(uTint,uTint*1.9+.05,line*.7);
  float shine=uSolid<1.?pow(1.-abs(dot(n,normalize(uEye-vPoint))),2.)*.5:0., cover=min(1.,uSolid+shine+line*.35*(1.-uSolid));
  color=vec4(display(lit(base,n,vPoint,1.,uSolid<1.?.9:.28)),1.)*cover;
}`],
  sheet:[head+`
layout(location=0) in vec3 aPoint;
layout(location=1) in vec3 aNormal;
layout(location=2) in vec3 aTint;
uniform mat4 uCamera;
out vec3 vPoint,vNormal,vTint;
void main() { vPoint=aPoint; vNormal=aNormal; vTint=aTint; gl_Position=uCamera*vec4(aPoint,1.); }`,
  head+light+`
in vec3 vPoint,vNormal,vTint;
out vec4 color;
void main() { vec3 n=normalize(vNormal); if (dot(n,uEye-vPoint)<0.) n=-n; color=vec4(display(lit(vTint,n,vPoint,1.,.12)),1.); }`],
  ground:[head+`
layout(location=0) in vec3 aPoint;
uniform mat4 uCamera;
uniform vec4 uPlane;
out vec3 vPoint;
void main() { vPoint=vec3(aPoint.x*uPlane.w+uPlane.x,uPlane.y,aPoint.z*uPlane.w+uPlane.z); gl_Position=uCamera*vec4(vPoint,1.); }`,
  head+light+`
in vec3 vPoint;
uniform vec4 uPlane;
uniform vec4 uLine,uFloor,uShade;
uniform vec4 uNear[12];
uniform int uNearCount;
uniform float uGrid;
out vec4 color;
float lines(vec2 p,float width) {
  vec2 w=fwidth(p), g=abs(fract(p-.5)-.5)/max(w,vec2(1e-5));
  float fade=1.-smoothstep(.25,.7,max(w.x,w.y));
  return (1.-smoothstep(width-.5,width+.5,min(g.x,g.y)))*fade;
}
void main() {
  float r=length(vPoint.xz-uPlane.xz)/uPlane.w, fade=1.-smoothstep(.35,1.,r);
  float shade=1.-sunlight(vPoint,vec3(0.));
  float close=0.;
  for (int i=0;i<uNearCount;i++) {
    vec3 d=vPoint-uNear[i].xyz;
    float q=uNear[i].w*uNear[i].w;
    close+=q/(dot(d,d)+q*.35)*.42*smoothstep(3.2*uNear[i].w,0.,abs(d.y)-uNear[i].w);
  }
  float dark=clamp(shade*uShade.a+min(close,1.)*uShade.a*.9,0.,.8)*fade;
  float grid=max(lines(vPoint.xz,.9),lines(vPoint.xz*4.,.5)*.38)*uGrid*uLine.a*fade;
  vec4 base=vec4(uFloor.rgb,1.)*uFloor.a*fade;
  base=mix(base,vec4(uLine.rgb,1.),grid);
  color=vec4(uShade.rgb,1.)*dark+base*(1.-dark);
}`],
  ribbon:[head+`
layout(location=0) in vec2 aCorner;
layout(location=1) in vec3 aFrom;
layout(location=2) in vec3 aTo;
layout(location=3) in vec4 aColorA;
layout(location=4) in vec4 aColorB;
uniform mat4 uCamera;
uniform vec3 uScreen;
out vec4 vColor;
out float vSide;
void main() {
  vec4 a=uCamera*vec4(aFrom,1.), b=uCamera*vec4(aTo,1.);
  vec2 d=(b.xy/max(b.w,1e-4)-a.xy/max(a.w,1e-4))*uScreen.xy;
  float l=length(d);
  vec2 dir=l>1e-4?d/l:vec2(1.,0.), side=vec2(-dir.y,dir.x);
  vec4 p=mix(a,b,aCorner.x);
  vec2 off=(side*aCorner.y+dir*(aCorner.x*2.-1.)*.35)*uScreen.z;
  p.xy+=off/uScreen.xy*p.w;
  p.z-=.0004*p.w;
  vColor=mix(aColorA,aColorB,aCorner.x);
  vSide=aCorner.y;
  gl_Position=p;
}`,head+`
in vec4 vColor;
in float vSide;
out vec4 color;
void main() { float a=vColor.a*(1.-smoothstep(.55,1.,abs(vSide))); color=vec4(vColor.rgb*a,a); }`],
  disc:[head+`
layout(location=0) in vec2 aCorner;
layout(location=1) in vec4 aAt;
layout(location=2) in vec4 aColor;
uniform mat4 uCamera;
out vec2 vAt;
out vec4 vColor;
void main() { vAt=aCorner; vColor=aColor; gl_Position=uCamera*vec4(aAt.xyz+vec3(aCorner.x,0.,aCorner.y)*aAt.w,1.); gl_Position.z-=.0006*gl_Position.w; }`,
  head+`
in vec2 vAt;
in vec4 vColor;
out vec4 color;
void main() {
  float r=length(vAt), w=fwidth(r);
  float ring=smoothstep(.62-w,.62+w,r)*(1.-smoothstep(.92-w,.92+w,r)), fill=1.-smoothstep(.60,.92,r);
  float a=vColor.a*max(ring,fill*.34);
  if (a<.004) discard;
  color=vec4(vColor.rgb*a,a);
}`],
  dot:[head+`
layout(location=0) in vec3 aPoint;
uniform mat4 uCamera;
uniform vec4 uTurn;
uniform vec3 uAt;
uniform float uDot;
void main() { vec3 p=aPoint+2.*cross(uTurn.xyz,cross(uTurn.xyz,aPoint)+uTurn.w*aPoint)+uAt; gl_Position=uCamera*vec4(p,1.); gl_PointSize=clamp(uDot/gl_Position.w,2.,14.); }`,
  head+`
uniform vec3 uTint;
out vec4 color;
void main() { vec2 p=gl_PointCoord*2.-1.; if (dot(p,p)>1.) discard; color=vec4(pow(uTint*(1.1-.4*length(p)),vec3(1./2.2)),1.); }`]
};

sources.rodDepth=[sources.rod[0],onlyDepth];
sources.thingDepth=[sources.thing[0],onlyDepth];
sources.sheetDepth=[sources.sheet[0],onlyDepth];

function rodShape() { // half a ball at each end
  const points=[], faces=[], rings=10, around=14;
  for (let r=0;r<=rings+1;r++) {
    const end=r>rings/2?1:0, at=(r-end)/rings, tilt=(at-.5)*Math.PI;
    for (let a=0;a<around;a++) { const t=a/around*Math.PI*2; points.push(Math.cos(tilt)*Math.cos(t),Math.sin(tilt),Math.cos(tilt)*Math.sin(t),end); }
  }
  for (let r=0;r<=rings;r++) for (let a=0;a<around;a++) {
    const p=r*around+a, q=r*around+(a+1)%around;
    faces.push(p,p+around,q,q,p+around,q+around);
  }
  return {points:new Float32Array(points),faces:new Uint16Array(faces)};
}
function solids() {
  const out={}, box={points:[],faces:[]};
  for (let axis=0;axis<3;axis++) for (const dir of [1,-1]) {
    const base=box.points.length/6, u=(axis+1)%3, v=(axis+2)%3;
    for (const [a,b] of [[-.5,-.5],[.5,-.5],[.5,.5],[-.5,.5]]) {
      const p=[0,0,0], n=[0,0,0];
      p[axis]=dir*.5; p[u]=a*dir; p[v]=b; n[axis]=dir;
      box.points.push(...p,...n);
    }
    box.faces.push(base,base+1,base+2,base,base+2,base+3);
  }
  out.box=box;
  const tube={points:[],faces:[]}, n=36;
  for (let i=0;i<=n;i++) { const t=i/n*Math.PI*2, c=Math.cos(t), s=Math.sin(t); tube.points.push(c,.5,s,c,0,s,c,-.5,s,c,0,s); }
  for (let i=0;i<n;i++) tube.faces.push(i*2,i*2+2,i*2+1,i*2+1,i*2+2,i*2+3);
  for (const y of [.5,-.5]) {
    const base=tube.points.length/6;
    tube.points.push(0,y,0,0,y*2,0);
    for (let i=0;i<=n;i++) { const t=i/n*Math.PI*2; tube.points.push(Math.cos(t),y,Math.sin(t),0,y*2,0); }
    for (let i=0;i<n;i++) tube.faces.push(...(y>0?[base,base+i+2,base+i+1]:[base,base+i+1,base+i+2]));
  }
  out.cylinder=tube;
  const ball={points:[],faces:[]}, rows=18, cols=28;
  for (let r=0;r<=rows;r++) for (let c=0;c<=cols;c++) {
    const a=(r/rows-.5)*Math.PI, t=c/cols*Math.PI*2, p=[Math.cos(a)*Math.cos(t),Math.sin(a),Math.cos(a)*Math.sin(t)];
    ball.points.push(...p,...p);
  }
  for (let r=0;r<rows;r++) for (let c=0;c<cols;c++) { const p=r*(cols+1)+c; ball.faces.push(p,p+cols+1,p+1,p+1,p+cols+1,p+cols+2); }
  out.sphere=ball;
  return out;
}

export const canDraw=()=>{ try { return typeof WebGL2RenderingContext==='function'; } catch { return false; } };

// Returns null when this browser gives no WebGL 2 context. The page then keeps the film.
export function createRenderer(canvas,{onLost=()=>{},onBack=()=>{}}={}) {
  const gl=canvas.getContext('webgl2',{alpha:true,antialias:true,premultipliedAlpha:true,powerPreference:'low-power',failIfMajorPerformanceCaveat:false});
  if (!gl) return null;
  let programs={}, owned=null, gone=false;
  const meshes=new Map();

  function compile([vertex,fragment]) {
    const program=gl.createProgram();
    for (const [type,source] of [[gl.VERTEX_SHADER,vertex],[gl.FRAGMENT_SHADER,fragment]]) {
      const shader=gl.createShader(type);
      gl.shaderSource(shader,source);
      gl.compileShader(shader);
      gl.attachShader(program,shader);
      gl.deleteShader(shader);
    }
    gl.linkProgram(program);
    return program;
  }
  function uniforms(program) {
    const at={};
    for (let i=0,n=gl.getProgramParameter(program,gl.ACTIVE_UNIFORMS);i<n;i++) {
      const name=gl.getActiveUniform(program,i).name.replace(/\[0\]$/,'');
      at[name]=gl.getUniformLocation(program,name);
    }
    return at;
  }
  const buffer=(target,data,usage=gl.STATIC_DRAW)=>{ const b=gl.createBuffer(); gl.bindBuffer(target,b); gl.bufferData(target,data,usage); return b; };
  function attribute(at,size,type,stride,offset,{normalized=false,each=0}={}) {
    gl.enableVertexAttribArray(at);
    gl.vertexAttribPointer(at,size,type,normalized,stride,offset);
    gl.vertexAttribDivisor(at,each);
  }

  // The programs are handed to the driver at once, and it builds them beside the page. Asking for the result waits for it, so
  // that only happens right before the first picture.
  let compiled=null;
  const begin=()=>{ compiled=Object.fromEntries(Object.entries(sources).map(([k,s])=>[k,compile(s)])); };
  function setup() {
    if (!compiled) begin();
    programs={};
    for (const [k,p] of Object.entries(compiled)) {
      if (!gl.getProgramParameter(p,gl.LINK_STATUS)) {
        if (gl.isContextLost()) { compiled=null; return false; }
        throw Error('shader '+k+': '+(gl.getAttachedShaders(p).map(s=>gl.getShaderInfoLog(s)).filter(Boolean).join(' ') || gl.getProgramInfoLog(p)));
      }
      programs[k]={program:p,at:uniforms(p)};
    }
    owned={buffers:[],arrays:[]};
    const keep=(vao,...buffers)=>{ owned.arrays.push(vao); owned.buffers.push(...buffers); return vao; };
    const vao=()=>{ const v=gl.createVertexArray(); gl.bindVertexArray(v); return v; };
    const rod=rodShape();
    owned.rod=vao();
    const rodPoints=buffer(gl.ARRAY_BUFFER,rod.points);
    attribute(0,4,gl.FLOAT,0,0);
    owned.rodItems=buffer(gl.ARRAY_BUFFER,16,gl.DYNAMIC_DRAW);
    for (let i=0;i<3;i++) attribute(1+i,4,gl.FLOAT,48,i*16,{each:1});
    keep(owned.rod,rodPoints,owned.rodItems,buffer(gl.ELEMENT_ARRAY_BUFFER,rod.faces));
    owned.rodCount=rod.faces.length;
    owned.solids={};
    for (const [name,shape] of Object.entries(solids())) {
      const v=vao(), points=buffer(gl.ARRAY_BUFFER,new Float32Array(shape.points));
      attribute(0,3,gl.FLOAT,24,0);
      attribute(1,3,gl.FLOAT,24,12);
      keep(v,points,buffer(gl.ELEMENT_ARRAY_BUFFER,new Uint16Array(shape.faces)));
      owned.solids[name]={vao:v,count:shape.faces.length};
    }
    owned.ground=vao();
    const quad=buffer(gl.ARRAY_BUFFER,new Float32Array([-1,0,-1,-1,0,1,1,0,-1,1,0,1]));
    attribute(0,3,gl.FLOAT,0,0);
    keep(owned.ground,quad);
    owned.ribbon=vao();
    const corners=buffer(gl.ARRAY_BUFFER,new Float32Array([0,-1,0,1,1,-1,1,1]));
    attribute(0,2,gl.FLOAT,0,0);
    owned.ribbonItems=buffer(gl.ARRAY_BUFFER,16,gl.DYNAMIC_DRAW);
    attribute(1,3,gl.FLOAT,56,0,{each:1});
    attribute(2,3,gl.FLOAT,56,12,{each:1});
    attribute(3,4,gl.FLOAT,56,24,{each:1});
    attribute(4,4,gl.FLOAT,56,40,{each:1});
    keep(owned.ribbon,corners,owned.ribbonItems);
    owned.disc=vao();
    const square=buffer(gl.ARRAY_BUFFER,new Float32Array([-1,-1,-1,1,1,-1,1,1]));
    attribute(0,2,gl.FLOAT,0,0);
    owned.discItems=buffer(gl.ARRAY_BUFFER,16,gl.DYNAMIC_DRAW);
    attribute(1,4,gl.FLOAT,32,0,{each:1});
    attribute(2,4,gl.FLOAT,32,16,{each:1});
    keep(owned.disc,square,owned.discItems);
    owned.sheet=vao();
    owned.sheetItems=buffer(gl.ARRAY_BUFFER,16,gl.DYNAMIC_DRAW);
    for (let i=0;i<3;i++) attribute(i,3,gl.FLOAT,36,i*12);
    keep(owned.sheet,owned.sheetItems);
    owned.shadow=gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D,owned.shadow);
    gl.texStorage2D(gl.TEXTURE_2D,1,gl.DEPTH_COMPONENT24,shadowSize,shadowSize);
    for (const [k,v] of [[gl.TEXTURE_MIN_FILTER,gl.LINEAR],[gl.TEXTURE_MAG_FILTER,gl.LINEAR],[gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE],[gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE],
      [gl.TEXTURE_COMPARE_MODE,gl.COMPARE_REF_TO_TEXTURE],[gl.TEXTURE_COMPARE_FUNC,gl.LEQUAL]]) gl.texParameteri(gl.TEXTURE_2D,k,v);
    owned.shadowTarget=gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER,owned.shadowTarget);
    gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.TEXTURE_2D,owned.shadow,0);
    gl.drawBuffers([gl.NONE]);
    gl.bindFramebuffer(gl.FRAMEBUFFER,null);
    gl.bindVertexArray(null);
    compiled=null;
    return true;
  }

  const lost=event=>{ event.preventDefault(); gone=true; meshes.clear(); onLost(); };
  const back=()=>{ gone=false; compiled=null; try { if (setup()) onBack(); } catch { gone=true; } };
  canvas.addEventListener('webglcontextlost',lost);
  canvas.addEventListener('webglcontextrestored',back);
  gl.getExtension('KHR_parallel_shader_compile');
  begin();

  function meshOf(mesh) {
    let m=meshes.get(mesh);
    if (m) return m;
    const vao=gl.createVertexArray(), buffers=[];
    gl.bindVertexArray(vao);
    const bind=(at,data,size,type,normalized)=>{ buffers.push(buffer(gl.ARRAY_BUFFER,data)); attribute(at,size,type,0,0,{normalized}); };
    bind(0,mesh.points,3,gl.FLOAT);
    bind(1,mesh.normals,3,gl.FLOAT);
    bind(2,mesh.index,4,gl.UNSIGNED_BYTE);
    bind(3,mesh.weight,4,gl.UNSIGNED_BYTE,true);
    const extra=new Uint8Array(mesh.shade.length*2);
    for (let i=0;i<mesh.shade.length;i++) { extra[i*2]=mesh.shade[i]; extra[i*2+1]=mesh.part[i]?255:0; }
    bind(4,extra,2,gl.UNSIGNED_BYTE,true);
    buffers.push(buffer(gl.ELEMENT_ARRAY_BUFFER,mesh.faces));
    gl.bindVertexArray(null);
    m={vao,buffers,count:mesh.faces.length};
    meshes.set(mesh,m);
    return m;
  }
  // A shell of points and faces, every face with its own flat side.
  function shellOf(shape) {
    let m=meshes.get(shape);
    if (m) return m;
    const {points,faces}=shape, data=new Float32Array(faces.length*6);
    for (let i=0;i<faces.length;i+=3) {
      const p=[0,1,2].map(k=>[...points.subarray(faces[i+k]*3,faces[i+k]*3+3)]), u=sub(p[1],p[0]), v=sub(p[2],p[0]), n=normal(cross(u,v));
      p.forEach((q,k)=>data.set([...q,...n],(i+k)*6));
    }
    const vao=gl.createVertexArray();
    gl.bindVertexArray(vao);
    const b=buffer(gl.ARRAY_BUFFER,data);
    attribute(0,3,gl.FLOAT,24,0);
    attribute(1,3,gl.FLOAT,24,12);
    gl.bindVertexArray(null);
    m={vao,buffers:[b],count:faces.length};
    meshes.set(shape,m);
    return m;
  }
  const freeMesh=m=>{ gl.deleteVertexArray(m.vao); m.buffers.forEach(b=>gl.deleteBuffer(b)); };

  let sun, shadowMatrix=new Float32Array(16);
  const v3=(at,v)=>{ if (at) gl.uniform3fv(at,v); };
  function use(name,camera,pane) {
    const p=programs[name];
    gl.useProgram(p.program);
    if (p.at.uCamera) gl.uniformMatrix4fv(p.at.uCamera,false,camera);
    if (p.at.uShadowMap!==undefined && pane) {
      const {look}=pane;
      gl.uniform1i(p.at.uShadowMap,0);
      gl.uniformMatrix4fv(p.at.uShadow,false,shadowMatrix);
      v3(p.at.uEye,pane.camera.eye);
      v3(p.at.uSun,sun);
      v3(p.at.uSunTint,look.sun);
      v3(p.at.uSky,look.sky);
      v3(p.at.uEarth,look.earth);
      if (p.at.uGround) gl.uniform1f(p.at.uGround,pane.ground.y);
    }
    return p.at;
  }

  const unchanged=new Float32Array(boneCount);
  function drawFigures(list,camera,depthOnly,pane) {
    if (!list.length) return;
    const at=use(depthOnly?'bodyDepth':'body',camera,pane);
    for (const f of list) {
      const m=meshOf(f.mesh);
      gl.uniform4fv(at.uBones,f.bones);
      if (!depthOnly) {
        v3(at.uTint,f.tint);
        gl.uniform1f(at.uGhost,f.ghost||0);
        gl.uniform1fv(at.uChange,f.change || unchanged);
        gl.uniform1f(at.uContrast,f.change?(pane.look.suit<1?1:-1):0);
        if (!f.ghost) {
          for (const k of ['legs','shoe','glove','face','left','right']) v3(at['u'+k[0].toUpperCase()+k.slice(1)],f.colors[k]);
          v3(at.uWrist,f.marks.wrist.flat());
          v3(at.uArm,f.marks.arm.flat());
          v3(at.uFaceAt,f.marks.face);
          v3(at.uWaist,f.marks.waist);
          gl.uniform1f(at.uAnkle,f.marks.ankle);
          gl.uniform1f(at.uSize,f.marks.size);
          gl.uniform1f(at.uMarkSides,f.colors.sides);
        }
      }
      gl.bindVertexArray(m.vao);
      gl.drawElements(gl.TRIANGLES,m.count,gl.UNSIGNED_INT,0);
    }
  }
  function upload(target,data) {
    gl.bindBuffer(gl.ARRAY_BUFFER,target);
    gl.bufferData(gl.ARRAY_BUFFER,data,gl.DYNAMIC_DRAW);
  }
  function drawRods(rods,camera,pane) {
    if (!rods?.length) return;
    use(pane?'rod':'rodDepth',camera,pane);
    gl.bindVertexArray(owned.rod);
    upload(owned.rodItems,rods);
    gl.drawElementsInstanced(gl.TRIANGLES,owned.rodCount,gl.UNSIGNED_SHORT,0,rods.length/12);
  }
  function drawThings(things,camera,pane) {
    let at=null;
    for (const t of things) {
      const shell=t.shape.faces?shellOf(t.shape):null, solid=shell || owned.solids[t.shape.type];
      if (!solid) continue;
      at ??= use(pane?'thing':'thingDepth',camera,pane);
      const s=t.shape.size, size=shell?[1,1,1]:t.shape.type==='box'?s:t.shape.type==='sphere'?[s[0],s[0],s[0]]:[s[0],s[1],s[0]];
      gl.uniform4fv(at.uTurn,t.rotation);
      v3(at.uAt,t.position);
      v3(at.uScale,size.map(v=>Math.max(v,.002)));
      if (pane) { v3(at.uTint,t.tint); gl.uniform1f(at.uEdges,t.shape.type==='box'?1:0); gl.uniform1f(at.uSolid,t.solid ?? 1); }
      gl.bindVertexArray(solid.vao);
      if (shell) gl.drawArrays(gl.TRIANGLES,0,solid.count); else gl.drawElements(gl.TRIANGLES,solid.count,gl.UNSIGNED_SHORT,0);
    }
  }
  function drawSheets(sheets,camera,pane) {
    if (!sheets?.length) return;
    use(pane?'sheet':'sheetDepth',camera,pane);
    gl.bindVertexArray(owned.sheet);
    upload(owned.sheetItems,sheets);
    gl.disable(gl.CULL_FACE);
    gl.drawArrays(gl.TRIANGLES,0,sheets.length/9);
    if (pane) gl.enable(gl.CULL_FACE);
  }
  function drawClouds(things,camera,height) {
    let at=null;
    for (const t of things) {
      if (t.shape.type!=='points' || t.shape.faces) continue;
      at ??= use('dot',camera);
      let m=meshes.get(t.shape);
      if (!m) {
        const vao=gl.createVertexArray();
        gl.bindVertexArray(vao);
        const b=buffer(gl.ARRAY_BUFFER,t.shape.points);
        attribute(0,3,gl.FLOAT,0,0);
        m={vao,buffers:[b],count:t.shape.points.length/3};
        meshes.set(t.shape,m);
      }
      gl.uniform4fv(at.uTurn,t.rotation);
      v3(at.uAt,t.position);
      v3(at.uTint,t.tint);
      gl.uniform1f(at.uDot,height*.02);
      gl.bindVertexArray(m.vao);
      gl.drawArrays(gl.POINTS,0,m.count);
    }
  }

  function castShadows(pane) {
    const {center,radius}=pane.focus, distance=radius*3+4;
    lookAt(madd(center,sun,distance),center,[0,1,0],viewOfSun);
    // The shadow picture moves in whole pixels, so its edges stay still while the view follows someone.
    const step=2*radius/shadowSize;
    viewOfSun[12]=Math.round(viewOfSun[12]/step)*step;
    viewOfSun[13]=Math.round(viewOfSun[13]/step)*step;
    multiply(orthographic(radius,distance*2,boxOfSun),viewOfSun,shadowMatrix);
    gl.bindFramebuffer(gl.FRAMEBUFFER,owned.shadowTarget);
    gl.viewport(0,0,shadowSize,shadowSize);
    gl.disable(gl.SCISSOR_TEST);
    gl.disable(gl.BLEND);
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.POLYGON_OFFSET_FILL);
    gl.polygonOffset(1.5,3);
    drawFigures(pane.figures.filter(f=>!f.ghost || f.casts),shadowMatrix,true);
    drawRods(pane.rods,shadowMatrix);
    drawThings(pane.things.filter(t=>!(t.solid<1)),shadowMatrix);
    drawSheets(pane.sheets,shadowMatrix);
    gl.disable(gl.POLYGON_OFFSET_FILL);
    gl.bindFramebuffer(gl.FRAMEBUFFER,null);
  }
  const viewOfSun=new Float32Array(16), boxOfSun=new Float32Array(16);

  function drawPane(pane,height) {
    const [x,y,w,h]=pane.viewport, camera=pane.camera.matrix;
    sun=pane.look.direction;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D,null);
    castShadows(pane);
    gl.bindTexture(gl.TEXTURE_2D,owned.shadow);
    gl.viewport(x,height-y-h,w,h);
    gl.scissor(x,height-y-h,w,h);
    gl.enable(gl.SCISSOR_TEST);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.enable(gl.CULL_FACE);
    drawThings(pane.things.filter(t=>!(t.solid<1)),camera,pane);
    drawClouds(pane.things,camera,h);
    const solid=pane.figures.filter(f=>!f.ghost);
    if (pane.things.length) {
      // What a thing hides of a figure still shines through a little.
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
      gl.depthFunc(gl.GREATER);
      gl.depthMask(false);
      drawFigures(solid.map(f=>({...f,ghost:.2})),camera,false,pane);
      gl.depthFunc(gl.LEQUAL);
      gl.depthMask(true);
      gl.disable(gl.BLEND);
    }
    drawFigures(solid,camera,false,pane);
    drawRods(pane.rods,camera,pane);
    drawSheets(pane.sheets,camera,pane);
    gl.disable(gl.CULL_FACE);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    const at=use('ground',camera,pane), g=pane.ground;
    gl.uniform4f(at.uPlane,g.center[0],g.y,g.center[1],g.radius);
    gl.uniform4fv(at.uLine,pane.look.line);
    gl.uniform4fv(at.uFloor,pane.look.floor);
    gl.uniform4fv(at.uShade,pane.look.shade);
    gl.uniform1f(at.uGrid,g.grid?1:0);
    gl.uniform1i(at.uNearCount,Math.min(12,g.near.length));
    if (g.near.length) gl.uniform4fv(at.uNear,g.near.slice(0,12).flat());
    gl.bindVertexArray(owned.ground);
    gl.drawArrays(gl.TRIANGLE_STRIP,0,4);
    if (pane.discs?.length) {
      use('disc',camera);
      gl.bindVertexArray(owned.disc);
      upload(owned.discItems,pane.discs);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP,0,4,pane.discs.length/8);
    }
    // Glass comes last and hides nothing.
    const panes=pane.things.filter(t=>t.solid<1);
    if (panes.length) { gl.enable(gl.CULL_FACE); drawThings(panes,camera,pane); gl.disable(gl.CULL_FACE); }
    // A ghost writes its depth first, so only its outer skin shows.
    for (const ghost of pane.figures.filter(f=>f.ghost)) {
      gl.enable(gl.CULL_FACE);
      gl.colorMask(false,false,false,false);
      gl.depthMask(true);
      drawFigures([ghost],camera,true);
      gl.colorMask(true,true,true,true);
      gl.depthMask(false);
      drawFigures([ghost],camera,false,pane);
      gl.disable(gl.CULL_FACE);
    }
    if (pane.ribbons?.length) {
      const r=use('ribbon',camera);
      gl.uniform3f(r.uScreen,w/2,h/2,pane.lineWidth);
      gl.bindVertexArray(owned.ribbon);
      upload(owned.ribbonItems,pane.ribbons);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP,0,4,pane.ribbons.length/14);
    }
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.disable(gl.SCISSOR_TEST);
  }

  return {
    get lost() { return gone || gl.isContextLost(); },
    // Finishes what was begun. Throws when this computer cannot build a program.
    prepare() { return !!owned || setup(); },
    draw(width,height,panes) {
      if (this.lost || !this.prepare()) return false;
      if (canvas.width!==width || canvas.height!==height) { canvas.width=width; canvas.height=height; }
      gl.bindFramebuffer(gl.FRAMEBUFFER,null);
      gl.viewport(0,0,width,height);
      gl.clearColor(0,0,0,0);
      gl.depthMask(true);
      gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
      for (const pane of panes) drawPane(pane,height);
      gl.bindVertexArray(null);
      return true;
    },
    // Bodies of takes that are no longer shown.
    keepOnly(list) { for (const [mesh,m] of meshes) if (!list.includes(mesh)) { if (!gone) freeMesh(m); meshes.delete(mesh); } },
    dispose() {
      canvas.removeEventListener('webglcontextlost',lost);
      canvas.removeEventListener('webglcontextrestored',back);
      if (!gone && owned) {
        for (const m of meshes.values()) freeMesh(m);
        owned.arrays.forEach(v=>gl.deleteVertexArray(v));
        owned.buffers.forEach(b=>gl.deleteBuffer(b));
        gl.deleteFramebuffer(owned.shadowTarget);
        gl.deleteTexture(owned.shadow);
        Object.values(programs).forEach(p=>gl.deleteProgram(p.program));
      }
      meshes.clear();
      gone=true;
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    }
  };
}
