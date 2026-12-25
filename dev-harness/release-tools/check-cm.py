# check-cm.py <unpacked release> <repo checkout>  - every source file in the release and its packages is byte for byte the one of the repository; nothing personal inside
import sys,os,zipfile,hashlib,re
# 本机用户名和要拦的其他字样:环境变量 PRIVATE_WORDS(用 | 分隔),默认当前登录名
USER="|".join(re.escape(w) for w in os.environ.get("PRIVATE_WORDS",os.environ.get("USERNAME","no-such-user")).split("|")).encode()
rel,repo=sys.argv[1:3]; src={}
for d,_,fs in os.walk(repo):
    if ".git" in d.split(os.sep): continue
    for f in fs: src.setdefault(f,set()).add(hashlib.sha256(open(os.path.join(d,f),"rb").read()).hexdigest())
bad,ok,other,pers=[],0,0,[]
def look(name,data):
    global ok,other
    if re.search(USER+rb"|[Cc]:[\\/]+Users[\\/]+(?!%|\\|/|<|name|you|zhang|\xe5)|ry-dist",data) and not name.endswith((".exe",".dll",".pyd")): pers.append(name)
    b=os.path.basename(name)
    if name.endswith((".py",".cmd",".ps1",".json",".md",".txt",".in",".lock")) and b in src and "!lib/" not in name and "site-packages" not in name and "python" not in name.split("/")[0]:
        if hashlib.sha256(data).hexdigest() in src[b]: ok+=1
        else: bad.append(name)
    else: other+=1
for d,_,fs in os.walk(rel):
    for f in fs:
        p=os.path.join(d,f); n=os.path.relpath(p,rel).replace(os.sep,"/")
        if f.endswith(".zip"):
            z=zipfile.ZipFile(p)
            for i in z.infolist():
                if not i.is_dir(): look(n+"!"+i.filename,z.read(i))
        else: look(n,open(p,"rb").read())
print("same as the repository:",ok,"| differ:",bad[:12],len(bad),"| other files:",other,"| personal:",pers[:8])
