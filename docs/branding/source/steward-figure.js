/* the C2 steward: one crown of hair with a roll, and two eyes. poses of the seven old states are those of round 2 (rigLine.js, stew.js).
   new: three ways of "waits for you" (A = 甲, B = 乙, C = 丙), a light in the eyes, tilt of the whole head, a pearl. needs kit.js */
(function(G){const {line,ribbon,oval,disc,body,prof,closed,R}=G.K;
function held(q){const S=q.ls.map((v,i)=>[v,q.lt[i]]),L=line(0,0,0,S,q.sig,170);let a=0,T=0;q.ls.forEach((v,i)=>{T+=v;if(i<q.ai)a+=v;});
 const u=a/T*L.n,j=Math.min(L.n-1,Math.floor(u)),t=u-j,h0=L.H[j]+(L.H[j+1]-L.H[j])*t,x0=L.P[j][0]+(L.P[j+1][0]-L.P[j][0])*t,y0=L.P[j][1]+(L.P[j+1][1]-L.P[j][1])*t,d=q.h*R-h0,c=Math.cos(d),s=Math.sin(d);
 for(let i=0;i<=L.n;i++){const X=L.P[i][0]-x0,Y=L.P[i][1]-y0;L.P[i]=[q.x+X*c-Y*s,q.y+X*s+Y*c];L.H[i]+=d;}return L;}
/* thickness: the knots of round 2, rounded off, so that the inner edge has no flat pieces */
function soft(w){const n=170,W=8;let a=[];for(let i=-3*W;i<=n+3*W;i++)a.push(prof(w,Math.min(1,Math.max(0,i/n))));for(let p=0;p<3;p++){const b=a.slice();for(let i=0;i<a.length;i++){let t=0,m=0;for(let j=Math.max(0,i-W);j<=Math.min(a.length-1,i+W);j++){t+=a[j];m++;}b[i]=t/m;}a=b;}
 const e=a.slice(3*W,3*W+n+1),d0=prof(w,0)-e[0],d1=prof(w,1)-e[n];return e.map((v,i)=>v+d0*Math.max(0,1-i/20)+d1*Math.max(0,1-(n-i)/20));}
const SOFT=new Map(),softly=w=>{const k=w.join();let v=SOFT.get(k);if(!v){if(SOFT.size>400)SOFT.clear();SOFT.set(k,v=soft(w));}return v;};
/* the outline of the hair. a node every 24 degrees of turning or 14 units, so that few and long curves make the edge */
function strand(L,wl,wr){const {P,H,n}=L,ds=L.T/n,idx=[0];let a=0,d=0;for(let j=1;j<=n;j++){a+=Math.abs(H[j]-H[j-1]);d+=ds;if(a>.42||d>14){idx.push(j);a=d=0;}}if(n-idx[idx.length-1]<4)idx.pop();idx.push(n);
 const side=(w,g)=>j=>[P[j][0]+g*Math.sin(H[j])*w[j],P[j][1]-g*Math.cos(H[j])*w[j]],A=side(wl,1),B=side(wr,-1),ang=(S,j,g)=>{const a=S(Math.max(0,j-2)),b=S(Math.min(n,j+2));return Math.atan2((b[1]-a[1])*g,(b[0]-a[0])*g);},N=idx.map(j=>[...A(j),j==0||j==n?H[j]:ang(A,j,1)]);
 const cap=(j,g)=>{const e=(wl[j]+wr[j])/2,a=A(j),b=B(j);N.push([(a[0]+b[0])/2+g*Math.cos(H[j])*e,(a[1]+b[1])/2+g*Math.sin(H[j])*e,H[j]+g*Math.PI/2]);};
 cap(n,1);for(const j of idx.slice().reverse())N.push([...B(j),j==0||j==n?H[j]+Math.PI:ang(B,j,-1)]);cap(0,-1);return closed(N);}
function draw(q){const l=[['f',G.C2&&G.C2.raw?ribbon(held(q),q.wl,q.wr,34):strand(held(q),softly(q.wl),softly(q.wr)),'b']],c=Math.cos(q.er*R),s=Math.sin(q.er*R);
 for(const g of[-1,1]){const x=q.ex+g*q.eg*c,y=q.ey+g*q.eg*s,a=q.lx*q.rx,b=q.ly*q.ry;
  l.push(['f',oval(x,y,q.rx,q.ry,q.eb,q.er)+(q.gl>.06?disc(x+a*c-b*s,y+a*s+b*c,q.rx*q.gl):''),'b']);} // the light in the eye is a hole in the same path
 if(q.p>.3)l.push(['f',disc(q.px,q.py,q.p),'g']);return l;}
const H0={sig:9,ai:2,x:50,y:29,h:4,ls:[46,50,37,28,9],lt:[56,66,82,176,50],wl:[3,4.8,6.8,7.6,6.6,5,4.2],wr:[3,6.8,11.4,11.4,7,5,4.2],ex:46,ey:84,eg:8.6,rx:3.6,ry:6,eb:0,er:0,gl:0,lx:.3,ly:-.34,p:0,px:64,py:50};
const h=o=>({...JSON.parse(JSON.stringify(H0)),...o}),lids={rx:5.4,ry:1.65,eb:2.3};
function tilt(q,a,px=46,py=70){const c=Math.cos(a*R),s=Math.sin(a*R),r=(x,y)=>[px+(x-px)*c-(y-py)*s,py+(x-px)*s+(y-py)*c];[q.x,q.y]=r(q.x,q.y);[q.ex,q.ey]=r(q.ex,q.ey);[q.px,q.py]=r(q.px,q.py);q.h+=a;q.er+=a;return q;}
const POSE={idle:h({}),
 listening:h({h:10,x:58,lt:[54,64,78,112,14],ls:[46,50,40,28,10],ex:53,ey:87,ry:6.7,rx:3.8,er:6}),
 thinking:h({h:-3,x:48,lt:[56,66,86,186,60],ex:46,ey:77.5,ry:5.7,er:-5}),
 working:h({h:13,x:58,y:33,ex:60,ey:90,ry:4.6,er:9}),
 done:h({h:11,x:56,y:35,ex:57,ey:92,er:8,...lids}),
 error:h({h:14,x:60,y:40,ls:[44,48,40,24,8],lt:[50,64,72,24,4],ex:61,ey:93,ry:4.6,er:10}),
 sleeping:h({h:4,x:58,y:55,ls:[40,46,34,27,9],lt:[34,50,86,176,50],ex:54,ey:100,er:3,...lids,eb:1.9})};
/* sizes: L from 40 px, M 24 to 39, S 18 to 23, T below 18 (only "waits for you" has its own T) */
const VB={L:[0,8,120,120],M:[0,8,116,116],S:[0,6,114,114],T:[0,6,114,114]},SG={L:[106,30,1],M:[104,28,1.25],S:[100,28,1.5],T:[100,28,1.5]};
const tier=px=>px>=40?'L':px>=24?'M':px>=18?'S':'T';
function tune(z,st,q){q=JSON.parse(JSON.stringify(q));if(z=='L')return q;const S=z!='M',k=S?1.5:1.25;q.rx*=k;q.ry*=q.eb?k*1.1:k;q.eb*=k;
 q.eg*=S?1.12:1.05;const g=S?1.3:1.14;q.wl=q.wl.map(v=>v*g);q.wr=q.wr.map((v,i)=>v*(i>1&&i<4?1:g));if(st!='error'){q.ls[4]*=.3;q.lt[3]*=S?.74:.86;}return q;}
/* ---- waits for you */
const W={rx:4.6,ry:7.4,eg:9.4,gl:.38},g=(q,k)=>{q.wl=q.wl.map(v=>v*k);q.wr=q.wr.map((v,i)=>v*(i>1&&i<4?1:k));return q;};
const WAIT={
 A:{L:tilt(h({x:51,ex:49,ey:80,...W}),-12),
    M:g(tilt(h({x:52,ls:[46,50,37,28,2.7],lt:[56,66,82,151,50],ex:49,ey:81.5,rx:5.3,ry:8.6,eg:9.8}),-12),1.14),
    S:g(tilt(h({x:53,ls:[46,50,37,28,2.7],lt:[56,66,82,130,50],ex:50,ey:81.5,rx:6,ry:9.4,eg:10.4}),-12),1.3),
    T:g(tilt(h({x:53,ls:[46,50,37,26,2.7],lt:[56,66,82,124,50],ex:50,ey:82,rx:6.4,ry:9.8,eg:11}),-10),1.34)},
 B:{L:tilt(h({x:51.5,y:29.5,ls:[46,50,36,58,10],lt:[56,66,60,184,40],ex:37.5,ey:89,...W,rx:4.4,ry:7,eg:9,p:8.6,px:63.7,py:56.3}),-3),
    M:g(tilt(h({x:52,y:29.5,ls:[46,50,36,60,5],lt:[56,66,58,166,12],ex:37.5,ey:91,rx:4.9,ry:7.8,eg:9.2,p:9.6,px:64.5,py:57}),-3),1.1),
    S:g(tilt(h({x:53,y:30,ls:[46,50,35,65,2],lt:[56,66,54,156,5],ex:37,ey:95,rx:5.4,ry:7.8,eg:9.8,p:10.4,px:64,py:59}),-3),1.15),
    T:g(tilt(h({x:53,y:30,ls:[46,50,35,64,2],lt:[56,66,54,150,4],ex:37,ey:96,rx:5.8,ry:7.8,eg:10,p:11.4,px:64,py:59}),-3),1.12)},
 C:{L:tilt(h({x:51,ex:48,ey:81,...W}),-6),
    M:g(tilt(h({x:51,ls:[46,50,37,28,2.7],lt:[56,66,82,151,50],ex:48,ey:82.5,rx:5.2,ry:8.4,eg:9.8}),-6),1.14),
    S:g(tilt(h({x:52,ls:[46,50,37,28,2.7],lt:[56,66,82,130,50],ex:49,ey:83,rx:5.8,ry:9,eg:10.4}),-6),1.3),
    T:g(tilt(h({x:52,ls:[46,50,37,26,2.7],lt:[56,66,82,124,50],ex:49,ey:83,rx:6.2,ry:9.4,eg:11}),-5),1.34)}};
for(const [z,x,y,p] of [['L',62.1,57.1,8.7],['M',61,57.6,10.4],['S',61,60.2,11.2],['T',60,59.4,11.4]])Object.assign(WAIT.B[z],{px:x,py:y,p}); // the pearl stands where the gap to the hair is even
const pose=(st,z,v)=>st=='waiting'?JSON.parse(JSON.stringify(WAIT[v||G.C2.pick][z])):tune(z,st,POSE[st]);
/* the gold beside the figure */
const DOT={L:[100,51,8.4],M:[101.6,51.5,10.4],S:[99.8,48.8,12],T:[99.8,48.8,13.6]};
const COMMA=[[3.6,-9,197,.5,.5],[-5.4,3.2,92,1,1],[.2,9.2,0,1,1],[5.6,3.8,-90,1,1],[.8,-1.4,188,1,.45]],Q={L:[96,111.4,35,1.14],M:[93,107.4,33.5,1.3],S:[90.6,105.8,27,1.36],T:[99,0,30,2.1]};
const comma=(x,y,s)=>['f',body(COMMA.map(n=>[x+n[0]*s,y+n[1]*s,n[2],n[3],n[4]])),'g'];
/* m: movement of the sign {k: size, a: lift of the first, b: lift of the second} */
const SGX={doneM:[101,28,1.25],doneS:[96.4,28,1.42],doneT:[96.4,28,1.42],errorS:[100,30.4,1.5],errorT:[100,30.4,1.5]}; // corrected in round 3: these signs were cut off at the edge
function sign(st,z,e=1,v,m={}){if(e<.05)return[];const [x,y,s0]=SGX[st+z]||SG[z],s=s0*e,X=a=>x+a*s,Y=a=>y+a*s+(m.dy||0),w=(z=='S'||z=='T'?4:z=='M'?3.2:2.6)*Math.min(1,e*1.5);v=v||G.C2.pick;
 if(st=='thinking')return[['f',ribbon(line(X(-8),Y(10),-86,[[12*s,30],[11*s,120],[9*s,130],[3*s,30]],4*s),[2.3*s,2.7*s,2.5*s,2.1*s]),'b']];
 if(st=='done')return[['f',ribbon(line(X(-11),Y(-1),47,[[8*s,0],[1.5*s,-94],[17*s,0]],.6*s),2.7*s),'b']];
 if(st=='error')return[['f',ribbon(line(x,Y(-13),90,[[14*s,0]],1),2.9*s),'r'],['f',disc(x,Y(10),3.3*s),'r']];
 if(st=='working')return[['f',ribbon(line(z=='S'||z=='T'?74:78,113,0,[[34*e,0]],1),w),'b']];
 if(st=='waiting'&&v=='A'){const d=DOT[z];return[['f',disc(d[0],d[1]-(m.a||0),d[2]*e*(m.k||1)),'g']];}
 if(st=='waiting'&&v=='C'){const c=Q[z];return c[1]?[comma(c[0],c[2]-(m.a||0),c[3]*e),comma(c[1],c[2]-(m.b||0),c[3]*e)]:[comma(c[0],c[2]-(m.a||0),c[3]*e)];}
 return[];}
/* the small beat of "waits for you". u: 0 to 1 within 0.6 s; look: a look at the gold, otherwise a slow blink. changes the pose, returns the movement of the sign */
const bell=t=>t<=0||t>=1?0:Math.sin(Math.PI*t)**2;
function beat(q,v,z,u,look){const k=z=='L'?1:1.7,e=bell(u);
 if(!look){const y=q.ry*(1-1.08*e),m=z=='L'?1.5:2;if(y<m){q.ry=m;q.eb=.9*(1-Math.max(0,y)/m);}else q.ry=y;if(q.ry<q.rx*1.1)q.gl=0;return{};}
 if(v=='A'){q.ex+=2.6*k*e;q.ey-=1.7*k*e;q.lx+=.16*e;return{k:1+.12*e,a:2.2*k*e};}
 if(v=='B'){q.p*=1+.1*k*e;q.lt[3]-=9*e;q.ex+=1.6*k*e;q.ey-=k*e;return{};}
 return{a:3*k*bell(u/.64),b:3*k*bell((u-.36)/.64)};}
function layers(st,z,v){const l=[...draw(pose(st,z,v)),...sign(st,z,1,v)];return st=='sleeping'?l.map(a=>[a[0],a[1],'z']):l;}
/* plain paths, no masks and no ids: many can stand in one page, on any ground */
const inner=(l,col)=>l.map(([k,d,c])=>`<path d="${d}"${d.indexOf('M',1)>0?' fill-rule="evenodd"':''} fill="${col[c]}"/>`).join('');
function svg(st,px,col,o={}){const z=o.tier||tier(px),vb=VB[z];return `<svg xmlns="http://www.w3.org/2000/svg" ${o.nosize?'':`width="${px}" height="${px}" `}viewBox="${vb.join(' ')}"${o.label?` role="img" aria-label="${o.label}"`:''}>${inner(layers(st,z,o.v),col)}</svg>`;}
G.C2={pick:'A',DOT,held,draw,tilt,h,POSE,WAIT,VB,tier,tune,pose,sign,beat,layers,inner,svg,STATES:['idle','listening','thinking','working','waiting','done','error','sleeping'],NAME:{idle:'就绪',listening:'在听',thinking:'在想',working:'在做',waiting:'等你',done:'做好了',error:'出错了',sleeping:'休息'}};
})(typeof globalThis!=='undefined'?globalThis:window);
