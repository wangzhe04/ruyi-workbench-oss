"""Replay candidate regressions with the checked-in fixtures, checking candidate server SHA before and after."""
import argparse
from datetime import datetime,timezone
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess

p=argparse.ArgumentParser()
p.add_argument('mode',choices=['source','managed','model','upgrade'])
p.add_argument('repo',type=Path)
p.add_argument('pkg',type=Path)
p.add_argument('output',type=Path)
p.add_argument('expected_server')
a=p.parse_args()
repo,pkg,out=(x.resolve() for x in [a.repo,a.pkg,a.output])
out.mkdir(exist_ok=False, parents=True)
node=pkg/'runtime/node/node.exe'
current=pkg/'app/server.js'
proof=repo/'docs/optimization-plan/evidence/semantic-retrieval-20261116'
sr3=proof/'sr3-accepted-search-20261202'
sr4=proof/'sr4-accepted-search-20261202'
def sha(p):
    with p.open('rb') as f:
        return hashlib.file_digest(f,'sha256').hexdigest()
def save(p,obj):
    p.write_bytes((json.dumps(obj,ensure_ascii=False,indent=2)+'\n').encode())
def now(): return datetime.now(timezone.utc).isoformat()
if not re.fullmatch('[0-9a-f]{64}',a.expected_server) or sha(current)!=a.expected_server:
    raise ValueError("candidate server digest mismatch")
source=repo/'ruyi-workbench/app/server.js'
if sha(source)!=sha(current): raise ValueError("candidate and checkout service differ")
records={'mode':a.mode,'started':now(),'candidateServerSha256':a.expected_server,'nodeSha256':sha(node),'lockSha256':sha(pkg/'resources/gemma2/portable-lock.json'),'runs':[]}
def run(name,args,inputs=(),expected=None,env=None):
    log=out/(name+'.log')
    home=out/('tmp-'+name)
    home.mkdir()
    e={**os.environ, 'TMP':str(home), 'TEMP':str(home), 'NO_COLOR':'1'}
    for var in ['RUYI_DISABLE_SEMANTIC','RUYI_SEMANTIC_GEMMA2_ROOT','RUYI_SEMANTIC_GEMMA2_LOCK_SHA256','RUYI_TEST_SERVER_JS']:
        e.pop(var,None)
    if env:e.update(env)
    r={'name':name,'started':now(), 'inputs':[(Path(x).name,sha(Path(x))) for x in inputs]}
    with log.open('wb') as fd:
        proc=subprocess.run([str(node),*map(str,args)],cwd=repo,env=e,stdout=fd,stderr=subprocess.STDOUT)
    raw=log.read_text(encoding='utf-8',errors='replace')
    count=len(re.findall(r'^PASS\s',raw,re.M)); tap=re.search(r'^# pass (\d+)',raw,re.M)
    if tap: count=int(tap[1])
    # Sidebar's harness also reports indented ✓/PASS summaries; bind raw JSON below.
    if name=='sidebar' and (out/'sidebar'/'receipt.json').is_file():
        checks=json.loads((out/'sidebar'/'receipt.json').read_bytes())['checks']
        count=sum(bool(v) for v in checks.values())
    r.update({'ended':now(),'exitCode':proc.returncode,'passCount':count,'log':log.name,'logSha256':sha(log)})
    records['runs'].append(r)
    save(out/'receipt.json',records)
    print(name,proc.returncode,count,flush=True)
    if proc.returncode or (expected is not None and count!=expected):
        raise SystemExit('failed '+name)
if a.mode=='source':
    harness=repo/'dev-harness'
    scope=[harness/'unit/observation-index-scope.test.js',harness/'unit/observation-owner-proof.test.js']
    run('scope',['--test','--test-concurrency=1','--test-reporter=tap',*scope],scope,env={'RUYI_DISABLE_SEMANTIC':'1'})
    for label,file in [('messages','observation-messages.e2e.js'),('precompact','observation-precompact.e2e.js'),('snapshot-cap','observation-recall-snapshot-cap.e2e.js')]:
        run(label,[harness/file],[harness/file],env={'RUYI_DISABLE_SEMANTIC':'1'})
elif a.mode=='managed':
    script=sr4/'managed-cli-probe.cjs'
    run('managed-cli',[script,repo,pkg,out/'managed-cli'],[script,repo/'dev-harness/internal-mcp-cli-lifecycle.e2e.js'],env={'RUYI_DISABLE_SEMANTIC':'1'})
elif a.mode=='upgrade':
    script=repo/'dev-harness/offline-upgrade-drill.e2e.js'
    run('upgrade',[script],[script],25,{'RUYI_DISABLE_SEMANTIC':'1','RUYI_TEST_SERVER_JS':str(current)})
else:
    original=sr3/'consumer-probe.cjs'
    old=b"'5dabf11971048da7188eda9fcc0d8c84b45ace259716e8f1496913b309b55889'"
    if sha(original)!='9bae8c49725b319046a9d4c979ff08f0e4d60a5354a696c7f1ec6edde2d0c5c2':raise ValueError('original consumer probe changed')
    body=original.read_bytes()
    if body.count(old)!=1:raise ValueError('unexpected candidate binding')
    adapted=out/'consumer-candidate.cjs'; adapted.write_bytes(body.replace(old,b'process.argv[5]'))
    run('consumers',[adapted,pkg,repo,out/'consumers',a.expected_server],[original,adapted],14)
    sidebar=sr3/'sidebar-probe.cjs'
    run('sidebar',[sidebar,repo,pkg,out/'sidebar'],[sidebar],17)
    search=repo/'dev-harness/session-search.e2e.js'
    run('packaged-search-node',[search,'--gemma2-package',pkg],[search],43)
    run('packaged-search-exe',[search,'--gemma2-package',pkg,'--package-exe'],[search],43)
if sha(current)!=a.expected_server or sha(source)!=a.expected_server:raise ValueError('server changed during run')
records['ended']=now()
save(out/'receipt.json',records)
