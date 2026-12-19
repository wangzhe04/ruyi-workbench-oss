import argparse,hashlib,json,zipfile
from pathlib import Path
p=argparse.ArgumentParser()
for k in ("installed","report","head"):p.add_argument("--"+k,required=True)
a=p.parse_args();r=Path(a.installed).resolve()/"resources"
lock=json.loads((r/"media-runtime-sources.json").read_text(encoding="utf-8"))
archive=lock["artifacts"][0];source=r/"media-runtime-sources"/archive["path"]
with source.open("rb") as f: assert hashlib.file_digest(f,"sha256").hexdigest()==archive["sha256"]
with zipfile.ZipFile(source) as z:
    entries=z.infolist();names=[i.filename for i in entries]
    assert len({n.casefold() for n in names})==len(names)
    manifestBytes=z.read(lock["sourceManifest"]);digest=hashlib.sha256(manifestBytes).hexdigest()
    assert digest==lock["sourceContentLockSha256"]
    listed=json.loads(manifestBytes)
    assert isinstance(listed["profile"],str) and listed["profile"] and listed["schema"]==1
    files=listed["files"]
    assert {i["path"] for i in files}|{lock["sourceManifest"]}==set(names)
    assert len(files)+1==len(names)
    for f in files:
        i=z.getinfo(f["path"]);assert i.file_size==f["bytes"]
        with z.open(i) as b:assert hashlib.file_digest(b,"sha256").hexdigest()==f["sha256"]
    fontRows=[f for f in files if f["path"].startswith("fonts/wenquanyi/")]
    assert {"fonts/wenquanyi/WenQuanYiMicroHei.ttf.gz","fonts/wenquanyi/WQY_APL2.txt","fonts/wenquanyi/README.md"}<={f["path"] for f in fontRows}
    summary={"fontRows":fontRows,"schema":1,"sourceHead":a.head,"profile":lock["profile"],"ordinaryFullExtractedSidecar":archive,"sourceArchiveProfile":listed["profile"],"contentLockSha256":digest,"filesChecked":len(files),"archiveEntries":len(entries),"expandedMemberBytes":sum(i.file_size for i in entries),"sourceFileBytes":sum(i["bytes"] for i in files),"crcAndContentDigestsMatched":True}
Path(a.report).write_text(json.dumps(summary,indent=2)+"\n",encoding="utf-8")
print("Nested source archive verified",len(files),"bound files.")
