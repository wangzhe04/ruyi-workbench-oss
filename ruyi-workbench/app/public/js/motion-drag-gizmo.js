// The editor's coordinates are CSS pixels. Each pane has its own camera; both edit the same world-space point.
import { clamp, cross, dot, length, madd, normal, project, scale, turn } from './motion-stage-math.js';
import { angleLimits, pull } from './motion-drag-model.js';

const axes='xyz', planes=['xy','xz','yz'], basis=[[1,0,0],[0,1,0],[0,0,1]];
const colours=['#dc5054','#159565','#4287e4'], degrees=180/Math.PI;
const unit=(x,y)=>{ const n=Math.hypot(x,y); return n>1e-8?[x/n,y/n]:[1,0]; };
const cross2=([x,y],[u,v])=>x*v-y*u;
const threshold=.22;

// The gradients of projected x and y at the joint, including perspective off the centre line.
function camera({matrix,point,width,height}) {
  const at=project(matrix,point);
  if (!at || !(width>0 && height>0)) return null;
  const {x,y,w}=at, row=i=>[matrix[i],matrix[i+4],matrix[i+8]], depth=row(3);
  const right=row(0), up=row(1);
  const dx=scale(madd(right,depth,1-2*x),width/(2*w)), dy=scale(madd(up,depth,2*y-1),-height/(2*w));
  const eye=normal(cross(dy,dx)), ahead=normal(depth,normal(cross(up,right)));
  const screen=v=>[dot(dx,v),dot(dy,v)];
  const visible=i=>length(cross(eye,basis[i]))>=threshold;
  const face=mode=>Math.abs(eye[3-axes.indexOf(mode[0])-axes.indexOf(mode[1])]);
  return {x:x*width,y:y*height,w,depth,eye,ahead,screen,visible,face};
}

// One pointer or wheel increment. A foreshortened axis must never amplify a small movement into a leap.
export function dragPosition(options) {
  const {matrix,width,height,point,part,dx=0,dy=0,steps=0,fine=false}=options, cam=camera(options);
  if (!cam) return point;
  const gain=fine?.25:1, body=part==='body', mode=options.mode || (body?'xz':'');
  if (!mode) {
    const free=pull(matrix,point,dx*gain,dy*gain,width,height);
    const distance=steps*.02*gain;
    // A point wheeled behind the camera would disappear along with the handle that could bring it back.
    return distance<0 && cam.w+distance*dot(cam.depth,cam.ahead)<=.05?free:madd(free,cam.ahead,distance);
  }
  if (body && mode.includes('y')) return point;
  const i=axes.indexOf(mode[0]), j=axes.indexOf(mode[1]), limit=Math.min(.32,Math.hypot(dx,dy)*.007)*gain;
  if (i<0 || !limit) return point;
  const a=cam.screen(basis[i]), delta=[0,0,0];
  if (mode.length===1) {
    if (!cam.visible(i)) return point;
    delta[i]=(a[0]*dx+a[1]*dy)*gain/(a[0]**2+a[1]**2);
  } else if (planes.includes(mode) && cam.face(mode)>=threshold) {
    const b=cam.screen(basis[j]), area=cross2(a,b);
    delta[i]=cross2([dx,dy],b)*gain/area;
    delta[j]=cross2(a,[dx,dy])*gain/area;
  } else if (body && !options.mode) {
    // At ground level the floor projects to a line. Across still works; dragging up moves farther away.
    const forward=normal([cam.ahead[0],0,cam.ahead[2]],[0,0,-1]);
    const across=cross(forward,basis[1]), metres=Math.min(gain/Math.hypot(...cam.screen(across)),limit/Math.hypot(dx,dy));
    return madd(madd(point,across,dx*metres),forward,-dy*metres);
  } else return point;
  const depth=cam.w-dot(cam.depth,delta), size=length(delta);
  return !size || !Number.isFinite(size)?point:madd(point,delta,Math.min(cam.w/Math.max(depth,1e-6),limit/size));
}

// Positive angles follow the engine: pitch down, roll to the figure's left, shoulders up/forward,
// and opposite swivel signs on arms and legs. The limb's rotation axis runs from its root to the wrist/ankle.
function ring({part,axis,heading=0},cam,key) {
  const side=part.startsWith('left-')?1:-1, c=Math.cos(heading), s=Math.sin(heading);
  const directions={yawDegrees:basis[1],pitchDegrees:[c,0,-s],twistDegrees:basis[1],leanDegrees:[c,0,-s],
    sideDegrees:[-s,0,-c],raiseDegrees:[side*s,0,side*c],forwardDegrees:[0,-side,0],
    swivelDegrees:scale(normal(axis || basis[1]),part.endsWith('-knee')?-side:side)};
  const normalAxis=directions[key], facing=dot(normalAxis,cam.eye);
  const [u,v]=unit(...cam.screen(cross(normalAxis,cam.eye)));
  // An edge-on ring stays wide enough to pick on both sides.
  const aspect=(Math.sign(facing)||1)*Math.max(.36,Math.abs(facing));
  const angle=(x,y)=>Math.atan2((v*x-u*y)/aspect,u*x+v*y);
  return {u,v,aspect,angle};
}

export function dragAngles(options) {
  const {part,mode,x,y,dx=0,dy=0,angles={},fine=false}=options, limits=angleLimits[part];
  const next={...angles}, gain=fine?.25:1;
  const change=(key,amount)=>{
    if (Number.isFinite(amount)) next[key]=clamp((angles[key] || 0)+amount*gain,...limits[key]);
  };
  if (!limits) return next;
  if (mode && Object.hasOwn(limits,mode)) {
    const cam=camera(options);
    if (!cam) return next;
    const {angle}=ring(options,cam,mode), a=x-cam.x, b=y-cam.y;
    if (Math.hypot(a,b)<8 || Math.hypot(a+dx,b+dy)<8) return next;
    const delta=turn(angle(a+dx,b+dy)-angle(a,b))*degrees;
    change(mode,clamp(delta,-45,45));
  } else if (!mode) {
    if (part==='head') { change('yawDegrees',dx*.5); change('pitchDegrees',dy*.5); }
    else if (part==='chest') { change('twistDegrees',dx*.5); change('leanDegrees',dy*.5); }
    else if (part.endsWith('-shoulder')) { change('raiseDegrees',-dy*.35); change('forwardDegrees',dx*.35); }
    else change('swivelDegrees',(part.startsWith('left-')?dx:-dx)*.6);
  }
  return next;
}

// One stable focusable SVG group per operation. Never replace a node that may own pointer capture.
export function createGizmo(layer,bind,doc=document) {
  const make=(tag,attrs={})=>{
    const node=doc.createElementNS('http://www.w3.org/2000/svg',tag);
    for (const [key,value] of Object.entries(attrs)) node.setAttribute(key,String(value));
    return node;
  };
  const svg=make('svg',{class:'md-gizmo',width:'100%',height:'100%','pointer-events':'none'});
  Object.assign(svg.style,{position:'absolute',inset:'0',display:'none',touchAction:'none'});
  layer.prepend(svg);
  const controls=new Map();
  function control(mode,type,colour) {
    const group=make('g',{'data-mode':mode,class:'md-'+type,tabindex:-1,cursor:'grab',color:colour,'stroke-linecap':'round'});
    const hit=make('path',{stroke:'transparent','stroke-width':type==='ring'?13:18,fill:'none','pointer-events':'stroke'});
    const line=make('path',{stroke:'currentColor','stroke-width':2.5,fill:'none'});
    group.append(hit,line);
    svg.append(group);
    bind(group,mode);
    controls.set(mode,{group,hit,line});
    return group;
  }
  const angleAxis={pitchDegrees:0,leanDegrees:0,yawDegrees:1,twistDegrees:1,forwardDegrees:1,sideDegrees:2,raiseDegrees:2};
  for (const key of [...Object.keys(angleAxis),'swivelDegrees']) {
    control(key,'ring',colours[angleAxis[key]] || 'var(--ms-fill)');
    const {line,hit}=controls.get(key);
    for (const path of [line,hit]) {
      path.setAttribute('d','M-47 0A47 47 0 1 0 47 0A47 47 0 1 0-47 0Z');
      path.setAttribute('vector-effect','non-scaling-stroke');
    }
  }
  for (const [i,key] of [...axes].entries()) {
    const group=control(key,'axis',colours[i]), item=controls.get(key);
    item.hit.setAttribute('d','M17 0H58');
    item.line.setAttribute('d','M13 0H56M48 -4L56 0L48 4');
    item.label=make('text',{x:67,y:0,'font-size':12,'font-weight':700,'text-anchor':'middle','dominant-baseline':'central',fill:'currentColor'});
    group.append(item.label);
  }
  for (const key of planes) {
    const group=control(key,'plane',colours[axes.indexOf(key[0])]), {line,hit}=controls.get(key);
    hit.setAttribute('d','M-3 0H3');
    line.setAttribute('d','M-6 6V-6H6V6Z');
    line.setAttribute('fill','var(--ms-glass)');
    group.append(make('path',{stroke:colours[axes.indexOf(key[1])],'stroke-width':2.5,fill:'none',d:'M6 -6V6H-6'}));
  }
  return options=>{
    const cam=options && camera(options);
    svg.style.display=cam?'block':'none';
    if (!cam) return;
    const {part,width,height}=options, {x,y}=cam;
    const active=new Set(), show=(mode,transform)=>{
      controls.get(mode).group.setAttribute('transform','translate('+x+' '+y+') '+transform);
      active.add(mode);
    };
    if (angleLimits[part]) {
      for (const key of Object.keys(angleLimits[part])) {
        const {u,v,aspect}=ring(options,cam,key);
        show(key,'matrix('+[u,v,v*aspect,-u*aspect,0,0].join(' ')+')');
      }
    } else {
      const dirs={};
      for (const [i,key] of [...axes].entries()) {
        if ((part==='body' && i===1) || !cam.visible(i)) continue;
        let [a,b]=unit(...cam.screen(basis[i]));
        const reverse=x+a*75<0 || x+a*75>width || y+b*75<0 || y+b*75>height ||
          Object.values(dirs).some(([u,v])=>a*u+b*v>.94);
        if (reverse) { a=-a; b=-b; }
        dirs[key]=[a,b];
        const rotation=Math.atan2(b,a)*degrees, {label}=controls.get(key);
        label.textContent=(reverse?'−':'')+key.toUpperCase();
        label.setAttribute('transform','rotate('+(-rotation)+' 67 0)');
        show(key,'rotate('+rotation+')');
      }
      for (const key of planes) {
        const a=dirs[key[0]], b=dirs[key[1]];
        if (!a || !b || cam.face(key)<threshold) continue;
        const [u,v]=unit(a[0]+b[0],a[1]+b[1]), r=Math.min(48,Math.max(30,15/Math.abs(cross2([u,v],a))));
        show(key,'translate('+u*r+' '+v*r+')');
      }
    }
    for (const [mode,{group}] of controls) group.style.display=active.has(mode)?'':'none';
  };
}
