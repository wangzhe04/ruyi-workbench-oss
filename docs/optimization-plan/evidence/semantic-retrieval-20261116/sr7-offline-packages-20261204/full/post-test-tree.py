import concurrent.futures,gzip,hashlib,json,os,sys
from pathlib import Path
r=Path(sys.argv[1]).resolve();installed=r/"installed";report=json.loads((r/"zip-readback.json").read_text(encoding="utf-8"))
rows=[]
with gzip.open(r/report["inventory"]["filename"],"rt",encoding="utf-8") as f:
 for line in f:
  n,k,size,packed,method,crc,h=json.loads(line)
  if k=="file":rows.append((n,size,h))
def verify(row):
 n,size,expected=row;p=installed/n
 if not p.is_file() or p.stat().st_size!=size:return n
 with p.open("rb") as f:h=hashlib.file_digest(f,"sha256").hexdigest()
 return None if h==expected else n
with concurrent.futures.ThreadPoolExecutor(max_workers=7) as ex:changed=[i for i in ex.map(verify,rows) if i]
current={p.relative_to(installed).as_posix() for p in installed.rglob("*") if p.is_file()}
extra=sorted(current-{v[0] for v in rows})
out={"schema":1,"sourceHead":report["sourceHead"],"baselineZipSha256":report["archiveSha256"],"baselineFilesRehashedAfterTests":len(rows),"changedBaselineFiles":changed,"extraInstalledPaths":extra,"exactUnmodifiedInstalledTree":not changed and not extra}
(r/"post-test-tree.json").write_text(json.dumps(out,indent=2)+"\n",encoding="utf-8")
print("Post-test installed-tree equality:",out["exactUnmodifiedInstalledTree"],"changes",len(changed),"extras",len(extra))
if changed:raise SystemExit(1)
