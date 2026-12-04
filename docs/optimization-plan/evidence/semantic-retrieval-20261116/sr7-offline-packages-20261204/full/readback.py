import argparse, concurrent.futures, gzip, hashlib, json, os, stat, zipfile
from datetime import datetime, timezone
from pathlib import Path, PurePosixPath

def sha(path):
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()

def main():
    ap=argparse.ArgumentParser()
    for key in ("zip","stage","installed","report","head"): ap.add_argument("--"+key,required=True)
    a=ap.parse_args()
    archive,stage,dest,out=map(lambda s:Path(s).resolve(),(a.zip,a.stage,a.installed,a.report))
    assert len(a.head)==40 and all(n in "0123456789abcdef" for n in a.head)
    dest.mkdir()
    archiveRows={}
    names=set()
    compressedRows={}
    with zipfile.ZipFile(archive) as z:
        for i in z.infolist():
            name=i.filename.rstrip("/")
            alias=name.casefold()
            path=PurePosixPath(name)
            if not name or "\\" in name or ":" in name or any(s in ("",".","..") for s in name.split("/")) or path.is_absolute() or alias in names or stat.S_ISLNK(i.external_attr>>16):
                raise ValueError(f"Unexpected or duplicate ZIP member: {name}")
            names.add(alias)
            compressedRows[name]=(i.compress_size,i.compress_type,format(i.CRC,'08x'))
            real=dest.joinpath(*path.parts)
            if i.is_dir():
                real.mkdir(parents=True,exist_ok=True)
                continue
            real.parent.mkdir(parents=True,exist_ok=True)
            h=hashlib.sha256();size=0
            with z.open(i) as src,real.open("xb") as writer:
                for chunk in iter(lambda:src.read(1024*1024),b""):
                    h.update(chunk);writer.write(chunk);size+=len(chunk)
            if size!=i.file_size: raise ValueError(f"Truncated member: {name}")
            archiveRows[name]=(size,h.hexdigest())
    ready=out.parent/"extracted-ready.json"
    ready.write_text(json.dumps({"sourceHead":a.head,"zipFilesFullyInflated":len(archiveRows),"installedPath":str(dest),"stageAndInstalledHashComparison":"in progress"})+"\n",encoding="utf-8")
    print("Extracted",len(archiveRows),"files; comparing installed and stage hashes.",flush=True)
    def tree(p):
        return {f.relative_to(p).as_posix():f for f in p.rglob("*") if f.is_file()}
    ft=tree(stage);fd=tree(dest)
    if set(archiveRows)!=set(ft) or set(ft)!=set(fd):
        raise ValueError("Stage, ZIP and installed file sets differ")
    def check(name):
        t=archiveRows[name]
        if any(f.stat().st_size!=t[0] or sha(f)!=t[1] for f in (ft[name],fd[name])):
            raise ValueError("Stage/installed hash differs from ZIP for "+name)
    with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:
        for _ in pool.map(check,archiveRows): pass
    canonical=hashlib.sha256()
    for name,(sz,digest) in sorted(archiveRows.items()):
        canonical.update((name+"\0"+str(sz)+"\0"+digest+"\n").encode("utf-8"))
    materialRows={n:dict(bytes=row[0],sha256=row[1]) for n,row in sorted(archiveRows.items()) if n.startswith("resources/media-runtime-sources/") or n in {"mcp/ai-computer-control/offline-manifest.json","resources/gemma2/portable-lock.json","Ruyi.exe","RuyiDesktop.exe","app/server.js"}}
    inventory=out.parent/"archive-inventory.jsonl.gz"
    with inventory.open("xb") as f, gzip.GzipFile(filename="",mode="wb",fileobj=f,mtime=0) as gz:
        for n,(packed,method,crc) in sorted(compressedRows.items()):
            size,sd=archiveRows.get(n,(0,None))
            fields=[n,"file" if sd else "directory",size,packed,method,crc,sd]
            gz.write((json.dumps(fields,ensure_ascii=False,separators=(",",":"))+"\n").encode("utf-8"))
    summary=dict(schema=1,sourceHead=a.head,testUtc=datetime.now(timezone.utc).isoformat(),variant="full",archive=archive.name,archiveBytes=archive.stat().st_size,archiveSha256=sha(archive),zipDirectoryAndFileEntries=len(names),directoryCount=len(names)-len(archiveRows),compressedPayloadBytes=sum(r[0] for r in compressedRows.values()),inventory={"filename":inventory.name,"sha256":sha(inventory),"columns":["path","kind","bytes","packedBytes","method","crc32","sha256"]},verifiedFileCount=len(archiveRows),verifiedBytes=sum(r[0] for r in archiveRows.values()),fileIndexSha256=canonical.hexdigest(),verification="Every ZIP member passed CRC on complete extraction and each file SHA-256 equalled both the stage and installed tree.",keyFiles=materialRows)
    out.write_text(json.dumps(summary,indent=2)+"\n",encoding="utf-8")
    print(summary["archiveSha256"],summary["verifiedFileCount"],summary["verifiedBytes"],flush=True)
if __name__=="__main__":main()
