"""Lists the failed unit tests of a saved job log with their first message lines: python unit-fails.py <log> [skip regex]"""
import re, sys
L=[re.sub(r"^\ufeff?\S+Z ?","",re.sub(r"\x1b\[[0-9;]*m","",l)) for l in open(sys.argv[1],encoding="utf8",errors="replace").read().splitlines()]
i=max((k for k,l in enumerate(L) if l.startswith("✖ failing tests")),default=-1); blk=[];cur=None
if i<0: print("no list of failures"); sys.exit()
for l in L[i+1:]:
    if l.startswith("test at "): cur=[l]; blk.append(cur)
    elif cur is not None and len(cur)<22: cur.append(l)
for b in blk:
    s=[x for x in b if x.strip()]
    if len(sys.argv)>2 and re.search(sys.argv[2],s[0]+s[1]): continue
    print("##",s[0][8:].replace("dev-harness","").replace("\\","/"),"|",s[1][:130]); print("     "," / ".join(x.strip()[:200] for x in s[2:14])[:900])
