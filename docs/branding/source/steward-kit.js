/* Own geometry kit (no libraries). Lines are defined by heading and turning along their length, so rolls open and close naturally.
   Outlines: cubic pieces that share tangents at every node; handle length is exact for circular arcs. */
(function(G){
const R=Math.PI/180;
const lerp=(a,b,t)=>a+(b-a)*t;
function mix(a,b,t){ if(typeof a==='number')return lerp(a,b,t); if(Array.isArray(a))return a.map((v,i)=>mix(v,b[i],t)); const o={}; for(const k in a)o[k]=k in b?mix(a[k],b[k],t):a[k]; return o; }
// centre line. segs: [length, turn in degrees] ; sig: smoothing length of the curvature
function line(x,y,h,segs,sig=5,n=150){
  const T=segs.reduce((s,a)=>s+a[0],0),ds=T/n,k=[];let i=0,e=segs[0][0];
  for(let j=0;j<=n;j++){const s=(j+.0)*ds;while(s>e+1e-9&&i<segs.length-1){i++;e+=segs[i][0];}k.push(segs[i][0]>1e-6?segs[i][1]*R/segs[i][0]:0);}
  const r=Math.max(1,Math.round(sig/ds));let q=k;
  for(let p=0;p<3;p++){const o=new Array(n+1);let s=0;const at=j=>q[j<0?0:j>n?n:j];for(let j=-r;j<=r;j++)s+=at(j);for(let j=0;j<=n;j++){o[j]=s/(2*r+1);s+=at(j+r+1)-at(j-r);}q=o;}
  const P=[[x,y]],H=[h*R];
  for(let j=0;j<n;j++){const a=H[j]+(q[j]+q[j+1])/4*ds;P.push([P[j][0]+Math.cos(a)*ds,P[j][1]+Math.sin(a)*ds]);H.push(H[j]+(q[j]+q[j+1])/2*ds);}
  return {P,H,T,n};
}
// smooth profile through equally spaced knots (monotone)
function prof(w,u){ if(typeof w==='number')return w; const m=w.length-1,x=Math.min(m-1e-9,Math.max(0,u*m)),i=Math.floor(x),t=x-i;
  const d=j=>{ if(j<=0||j>=m)return 0; const a=w[j]-w[j-1],b=w[j+1]-w[j]; return a*b<=0?0:2*a*b/(a+b);};
  return w[i]*(2*t**3-3*t*t+1)+d(i)*(t**3-2*t*t+t)+w[i+1]*(3*t*t-2*t**3)+d(i+1)*(t**3-t*t); }
const f=v=>{const s=(Math.round(v*100)/100);return Object.is(s,-0)?0:s;};
// nodes: [x,y,heading in radians] -> closed path; opt node[3], node[4]: handle factors in / out
function closed(N){ let d='M'+f(N[0][0])+' '+f(N[0][1]);
  for(let i=0;i<N.length;i++){const a=N[i],b=N[(i+1)%N.length],c=Math.hypot(b[0]-a[0],b[1]-a[1]);let t=b[2]-a[2];t=Math.atan2(Math.sin(t),Math.cos(t));
    const k=c/(3*Math.cos(t/4)**2),ka=k*(a[4]??1),kb=k*(b[3]??1);
    d+='C'+[a[0]+Math.cos(a[2])*ka,a[1]+Math.sin(a[2])*ka,b[0]-Math.cos(b[2])*kb,b[1]-Math.sin(b[2])*kb,b[0],b[1]].map(f).join(' ');}
  return d+'Z'; }
// a line with thickness. wl, wr: half widths to the left and right of travel. round ends
function ribbon(L,wl,wr,m=26){ wr=wr??wl; const {P,H,n}=L,A=[],B=[];
  for(let j=0;j<=n;j++){const u=j/n,a=prof(wl,u),b=prof(wr,u),s=Math.sin(H[j]),c=Math.cos(H[j]);A.push([P[j][0]+s*a,P[j][1]-c*a]);B.push([P[j][0]-s*b,P[j][1]+c*b]);}
  const ang=(Q,j,sg)=>{const a=Q[Math.max(0,j-1)],b=Q[Math.min(n,j+1)];return Math.atan2((b[1]-a[1])*sg,(b[0]-a[0])*sg);};
  const N=[],idx=[];for(let i=0;i<=m;i++)idx.push(Math.round(i*n/m));
  for(const j of idx)N.push([A[j][0],A[j][1],ang(A,j,1)]);
  let e=(prof(wl,1)+prof(wr,1))/2,c=[(A[n][0]+B[n][0])/2,(A[n][1]+B[n][1])/2];
  N[N.length-1][2]=H[n];N.push([c[0]+Math.cos(H[n])*e,c[1]+Math.sin(H[n])*e,H[n]+Math.PI/2]);
  for(const j of idx.slice().reverse())N.push([B[j][0],B[j][1],ang(B,j,-1)]);
  N[m+2][2]=H[n]+Math.PI;N[N.length-1][2]=H[0]+Math.PI;N[0][2]=H[0];
  e=(prof(wl,0)+prof(wr,0))/2;c=[(A[0][0]+B[0][0])/2,(A[0][1]+B[0][1])/2];N.push([c[0]-Math.cos(H[0])*e,c[1]-Math.sin(H[0])*e,H[0]-Math.PI/2]);
  return closed(N); }
// smooth closed body. nodes [x,y,heading in degrees, in, out]
const body=N=>closed(N.map(a=>[a[0],a[1],a[2]*R,a[3]??1,a[4]??1]));
// soft oval, can close to a curved line. rot in degrees, bend >0 : ends up (lowered lids)
function oval(x,y,rx,ry,bend=0,rot=0){ const c=Math.cos(rot*R),s=Math.sin(rot*R),k=.5523,q=Math.min(1,Math.max(0,(rx/ry-1)/2)),kx=lerp(k,.86,q),ky=lerp(k,.95,q);
  const p=(a,b)=>{const X=a*rx,Y=b*ry+(Math.abs(a)<.9?bend:0);return f(x+X*c-Y*s)+' '+f(y+X*s+Y*c);};
  return 'M'+p(-1,0)+'C'+p(-1,-ky)+' '+p(-kx,-1)+' '+p(0,-1)+'C'+p(kx,-1)+' '+p(1,-ky)+' '+p(1,0)+'C'+p(1,ky)+' '+p(kx,1)+' '+p(0,1)+'C'+p(-kx,1)+' '+p(-1,ky)+' '+p(-1,0)+'Z'; }
const disc=(x,y,r)=>oval(x,y,r,r);
G.K={line,ribbon,body,oval,disc,mix,lerp,prof,closed,R,f};
})(typeof globalThis!=='undefined'?globalThis:window);
