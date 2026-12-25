"""How the outlines of the mark (C2) were constructed. Not part of the build: the outlines themselves are the source (../mark.json).
Kept so that somebody who has to change the mark can start from its construction instead of from the points.
Needs Python 3 with numpy. `python mark_construction.py` draws all sizes again and says whether they are those of ../mark.json.

A line runs from the crown (heading 0) outwards to each side. Its shape is the radius of curvature as a function of the
heading, R(theta), so it can have no kink. Outer and inner edge are offsets of the centre line."""
import json,math,os,re
import numpy as np
D2=math.pi/180
def pchip(xs,ys,x):
    xs=np.asarray(xs,float);ys=np.asarray(ys,float);h=np.diff(xs);d=np.diff(ys)/h;m=np.zeros(len(xs))
    for i in range(1,len(xs)-1):
        if d[i-1]*d[i]>0: w1=2*h[i]+h[i-1];w2=h[i]+2*h[i-1];m[i]=(w1+w2)/(w1/d[i-1]+w2/d[i])
    m[0]=0 if len(xs)>2 and xs[0]==0 else d[0]; m[-1]=d[-1]
    i=np.clip(np.searchsorted(xs,x,side='right')-1,0,len(h)-1);t=np.clip((x-xs[i])/h[i],0,1)
    return ys[i]*(2*t**3-3*t*t+1)+h[i]*m[i]*(t**3-2*t*t+t)+ys[i+1]*(3*t*t-2*t**3)+h[i]*m[i+1]*(t**3-t*t)
def prof(d,x):
    if np.isscalar(d): return np.full_like(x,float(d))
    if callable(d): return d(x)
    k=sorted(d); return pchip(k,[d[a] for a in k],x) if len(k)>1 else np.full_like(x,float(d[k[0]]))
def side(R,end,ho,hi,sgn=1,n=1400,cap=1.06):
    """returns outer edge, cap, inner edge (each a polyline away from / back to the crown) and centre line"""
    t=np.linspace(0,end,n); r=prof(R,t); z=np.clip((t-(end-45))/45,0,1); r=r*(1+.55*z*z*(3-2*z)); th=t*D2;  # the roll opens a little before it ends: no knob
    dt=np.diff(th)
    c,s=np.cos(th),np.sin(th); f=r*c; g=r*s
    x=np.concatenate([[0],np.cumsum((f[1:]+f[:-1])/2*dt)]); y=np.concatenate([[0],np.cumsum((g[1:]+g[:-1])/2*dt)])
    P=np.stack([x,y],1); nrm=np.stack([s,-c],1)
    a=prof(ho,t)[:,None]; b=prof(hi,t)[:,None]; O=P+nrm*a; I=P-nrm*b
    m=(O[-1]+I[-1])/2; q=(O[-1]-I[-1])/2; tg=np.array([c[-1],s[-1]])*np.hypot(*q)*cap; A=np.linspace(0,math.pi,70)
    C=m+np.cos(A)[:,None]*q+np.sin(A)[:,None]*tg
    f=np.array([sgn,1]); return O*f,C*f,I[::-1]*f,P*f
def rot(p,a,c=(0,0)):
    a*=D2; M=np.array([[math.cos(a),math.sin(a)],[-math.sin(a),math.cos(a)]]); return (np.asarray(p)-c)@M+c
def whole(right,left,lean=0):
    """right,left: dicts R,end,ho,hi. Returns list of smooth pieces of one closed outline"""
    a=side(**right); b=side(**left,sgn=-1)
    inner=np.concatenate([a[2],b[2][::-1][1:]]) ; outer=np.concatenate([b[0][::-1],a[0][1:]])
    pcs=[outer,a[1],inner,b[1][::-1]]
    if lean: pcs=[rot(p,lean) for p in pcs]
    cl=[rot(a[3],lean),rot(b[3],lean)]
    return pcs,cl
# ---------- curves -> cubic Beziers
def fit(Q,ta,tb,tol,out):
    d=np.concatenate([[0],np.cumsum(np.hypot(*np.diff(Q,axis=0).T))]); L=d[-1]; u=d/L; p0,p3=Q[0],Q[-1]; keep=None
    for _ in range(12):
        b0,b1,b2,b3=(1-u)**3,3*u*(1-u)**2,3*u*u*(1-u),u**3
        X=Q-((b0+b1)[:,None]*p0+(b2+b3)[:,None]*p3); A1=b1[:,None]*ta; A2=-b2[:,None]*tb
        M=np.array([[(A1*A1).sum(),(A1*A2).sum()],[(A1*A2).sum(),(A2*A2).sum()]])
        try:a=np.linalg.solve(M,[(A1*X).sum(),(A2*X).sum()])
        except Exception:a=[L/3,L/3]
        if min(a)<L*.05:a=[L/3,L/3]
        p1=p0+a[0]*ta;p2=p3-a[1]*tb;B=b0[:,None]*p0+b1[:,None]*p1+b2[:,None]*p2+b3[:,None]*p3;e=np.hypot(*(B-Q).T).max()
        if keep is None or e<keep[0]:keep=(e,p1,p2)
        d1=3*((1-u)**2)[:,None]*(p1-p0)+6*(u*(1-u))[:,None]*(p2-p1)+3*(u*u)[:,None]*(p3-p2)
        u=np.clip(u-((B-Q)*d1).sum(1)/np.maximum((d1*d1).sum(1),1e-9),0,1);u[0]=0;u[-1]=1
    if keep[0]>tol and len(Q)>24:
        m=len(Q)//2;t=Q[m+1]-Q[m-1];t=t/np.hypot(*t);fit(Q[:m+1],ta,t,tol,out);fit(Q[m:],t,tb,tol,out)
    else:out.append((keep[1],keep[2],p3))
def topath(pcs,tf,tol=.06,dp=2):
    segs=[];st=None;u=lambda v:v/np.hypot(*v)
    for q in pcs:
        q=tf(q); q=q[np.concatenate([[True],np.hypot(*np.diff(q,axis=0).T)>1e-7])]
        if len(q)<4: continue
        if st is None: st=q[0]
        t=np.diff(q,axis=0);an=np.unwrap(np.arctan2(t[:,1],t[:,0]));cuts=[0];last=an[0]
        for i in range(6,len(an)-10):
            if abs(an[i]-last)>math.radians(80): cuts.append(i);last=an[i]
        cuts.append(len(q)-1)
        tg=lambda i:u(q[min(len(q)-1,i+(2 if 0<i<len(q)-1 else 1))]-q[max(0,i-(2 if 0<i<len(q)-1 else 1))])
        for a,b in zip(cuts,cuts[1:]): fit(q[a:b+1],tg(a),tg(b),tol,segs)
    f=lambda p:'%g %g'%(round(p[0],dp)+0,round(p[1],dp)+0)
    return 'M'+f(st)+''.join('C%s %s %s'%(f(a),f(b),f(c)) for a,b,c in segs)+'Z',len(segs)
def bounds(pcs): q=np.concatenate(pcs); return q.min(0),q.max(0)
def place(groups,size,W,H=None,dx=0,dy=0,tol=None):
    """groups: list of outlines (lists of pieces), scaled together so that they fit W x H in the middle of size"""
    allp=[p for g in groups for p in g]; a,b=bounds(allp); H=H or W; k=min(W/(b-a)[0],H/(b-a)[1]); c=(a+b)/2
    tf=lambda q:(q-c)*k+[size/2+dx,size/2+dy]
    r=[topath(g,tf,tol or .00012*size,2 if size>30 else 3) for g in groups]
    return ' '.join(d for d,_ in r),sum(n for _,n in r),tf,k
def soft(d,sig):
    """profile through the knots, then smoothed; mirror at the crown"""
    def f(x):
        y=prof(d,x);n=len(x);r=int(3*sig/(x[1]-x[0]));g=np.exp(-.5*(np.arange(-r,r+1)*(x[1]-x[0])/sig)**2);g/=g.sum()
        left=y[1:r+1][::-1] if d.get('even',True) else 2*y[0]-y[1:r+1][::-1]
        return np.convolve(np.concatenate([left,y,np.full(r,y[-1])]),g,'valid')
    return f
def S(R,end,ho,hi=None): return dict(R=R,end=end,ho=ho,hi=hi if hi is not None else ho)
def S(R,end,ho,hi=None): return dict(R=R,end=end,ho=ho,hi=hi if hi is not None else ho)
def gapfix(R,end,ho,gap,keys=(0,50,60)):
    """scale the crown radii until the outer edge of the roll stays gap/2 from the axis"""
    lo,hi=.5,1.9
    for _ in range(40):
        m=(lo+hi)/2; r={k:(v*m if k in keys else v) for k,v in R.items()}
        o,_,_,_=side(r,end,ho,ho); t=np.linspace(0,end,len(o)); g=o[t>185][:,0].min()*2
        if g<gap: lo=m
        else: hi=m
    return r
BIG={0:98,60:94,110:70,170:48,240:32,330:21,430:13}; SML={0:98,60:90,110:60,170:37,240:24,330:16}; B16={**BIG,170:52,240:36,330:25}
def full(e1=420,e2=345,w={0:9.5,200:9.5,340:7.5,420:6},hi={0:47,50:44,110:22,180:11.5,300:7.5,420:5},lean=-30,R1=BIG,R2=SML,gap=None,sm=12):
    """the full cloud: a wide roll on the left, a narrow one on the right, the crown filled, the whole leaning by 30 degrees"""
    R1=gapfix(R1,e1,w,gap); R2={**gapfix(R2,e2,w,gap),0:R1[0]}
    return [whole(S(R1,e1,w,soft(hi,sm)),S(R2,e2,w,soft(hi,sm)),lean)[0]]
# the drawing of each size (heavier line, wider opening and less roll when small) and the width it is given
FORM={256:(full(gap=14,sm=20),240),28:(full(385,325,10,{0:50,50:47,110:24,180:12,430:9},gap=18,sm=16),27.4),
      20:(full(375,315,10.5,{0:50,50:48,110:24,180:12.5,430:10},gap=22),19.4),
      16:(full(360,300,11,{0:52,50:50,110:24,180:13,430:11},gap=27,R1=B16,R2={**SML,170:42,240:28}),16)}
def free(s):
    g,W=FORM[s]; a,b=bounds([p for x in g for p in x]); h=(b-a)[1]*W/(b-a)[0]; dy=0
    if s<=20: top=s/2-h/2; dy=round(top)-top   # the crown begins on a full pixel
    return place(g,s,W,s*.96 if s>30 else s,dy=dy)[0]
def tile(s):
    W,f={256:(166,256),32:(22,20),24:(17,20),20:(14.4,16),16:(12.4,16)}[s]; g=FORM[f][0]
    a,b=bounds([p for x in g for p in x]); h=(b-a)[1]*W/(b-a)[0]; dx=dy=0
    if s<256: top=s/2-h/2; dy=round(top)-top; lf=s/2-W/2; dx=round(lf*2)/2-lf
    return place(g,s,W,s,dx=dx,dy=dy)[0]
if __name__=='__main__':
    kept=json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)),'..','mark.json'),encoding='utf-8')); num=lambda d:np.array([float(x) for x in re.findall(r'-?[\d.]+',d)])
    for kind,draw in(('free',free),('tile',tile)):
        for s in kept[kind]:
            a,b=num(kept[kind][s]),num(draw(int(s)))
            print(kind,s,'the same' if a.shape==b.shape and abs(a-b).max()<.02 else 'DIFFERENT')
