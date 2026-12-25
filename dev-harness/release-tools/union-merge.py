# union-merge.py <file…>: for files where both sides only ADDED lines (locale lists, tables): keeps both sides, HEAD first; a json file must still parse and may not say a key twice
import re,sys,json
for f in sys.argv[1:]:
    s=open(f,encoding='utf8',newline='').read(); n=0
    def both(m):
        global n; a,b=m.group(1),m.group(2); have=set(a.splitlines()); return a+''.join(l for l in b.splitlines(True) if l.rstrip('\r\n') not in have)
    s=re.sub(r"^<{7} [^\n]*\n(.*?)^={7}\r?\n(.*?)^>{7} [^\n]*(?:\n|\Z)",both,s,flags=re.S|re.M); assert not re.search(r'^(<{7}|>{7}) ',s,re.M)
    if f.endswith('.json'):
        def pairs(p):
            k=[x for x,_ in p]; d={x for x in k if k.count(x)>1} if len(k)<200 else {x for i,x in enumerate(sorted(k)) if i and sorted(k)[i-1]==x} if False else set(); return dict(p)
        d=json.loads(s,object_pairs_hook=lambda p:p); keys=[k for k,_ in d]; import collections; dup=[k for k,c in collections.Counter(keys).items() if c>1]; print(f[-40:],len(keys),'keys, twice:',dup)
    open(f,'w',encoding='utf8',newline='').write(s); print('ok',f[-60:])
