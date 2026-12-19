"""Recheck frozen candidate evidence and archived package bytes, with a local Git repository as cwd."""
import argparse
import gzip
import hashlib
import json
import subprocess
import zipfile
from pathlib import Path

parser = argparse.ArgumentParser()
parser.add_argument('--commit', required=True)
parser.add_argument('--slim', type=Path, required=True)
parser.add_argument('--full', type=Path, required=True)
parser.add_argument('--output', type=Path, required=True)
args = parser.parse_args()
sha = lambda data: hashlib.sha256(data).hexdigest()
def git(*argv):
    return subprocess.check_output(['git', *argv])
commit = git('rev-parse', args.commit).decode().strip()
product = 'ruyi-workbench/'
parent = 'docs/optimization-plan/evidence/semantic-retrieval-20261116/'
sr7 = parent + 'sr7-offline-packages-20261204/'
listing = git('ls-tree', '-r', '-z', commit).split(b'\x00')
blobs = {entry.split(b'\t', 1)[1].decode():entry.split(b'\t',1)[0].split()[-1].decode() for entry in listing if entry}
cat = subprocess.Popen(['git','cat-file','--batch'], stdin=subprocess.PIPE, stdout=subprocess.PIPE)
def blob(path):
    cat.stdin.write((blobs[path]+'\n').encode())
    cat.stdin.flush()
    header = cat.stdout.readline().split()
    assert header[0].decode()==blobs[path] and header[1]==b'blob'
    data=cat.stdout.read(int(header[-1]))
    assert cat.stdout.read(1)==b'\n'
    return data
def load(path):
    return json.loads(blob(path))
def ref(obj):
    return obj['path'] in blobs and sha(blob(obj['path'])) == obj['sha256']
def digest(stream):
    return hashlib.file_digest(stream,'sha256').hexdigest()
gates = load(parent+'release-gates.json')
accepted=load(sr7+'acceptance.json')
fast=load(sr7+'verification/regression.json')
archive_source=accepted['source']
ptree = git('rev-parse',commit+':ruyi-workbench').decode().strip()
htree = git('rev-parse',commit+':dev-harness').decode().strip()
assert ptree == fast['packagedProductTree'] == git('rev-parse',archive_source+':ruyi-workbench').decode().strip()
assert htree==fast['regressionHarnessTree']
items=accepted['rawEvidence']
assert len({x['path'] for x in items})==len(items) and all(ref(v) for v in items)
gate_checks=[]
for g in gates['gates']:
    rows = g.get('evidence',[])
    stale = [x['path'] for x in rows if not ref(x)]
    decision = g.get('productDecision',{})
    assert all(ref(x) for x in decision.get('evidence',[]))
    gate_checks.append({'id':g['id'],'recordedStatus':g['status'],'references':len(rows),'referencesMissingOrChanged':stale,
                        **({'productDecision':decision['decision'], 'measuredSource':decision['sourceCommit']} if decision else {})})
assert not any(v['referencesMissingOrChanged'] for v in gate_checks)
legacy = gates['bindings']
legacy_git = [x['path'] for x in legacy if not ref(x)]
legacy_missing = [x['path'] for x in legacy if x['path'] not in blobs]
required_paths=[product+'app/server.js',product+'semantic-runtime/gemma2-profile-validation.cjs',product+'semantic-runtime/gemma2-provider.cjs']
legacy_rows={x['path']:x for x in legacy}
raw_fast = gzip.decompress(blob(sr7+'verification/fast-final.log.gz')).decode()
assert 'tests 6284' in raw_fast and 'pass 6248' in raw_fast and '100 pass / 0 fail' in raw_fast
out={'schema':1,'frozenCandidate':commit,'packagedSource':archive_source,'productTree':ptree,'fastHarnessTree':htree,
    'fastRecord':fast['fast'],'priorRawEvidenceChecked':len(items),'atFreezeGates':gate_checks,
    'atFreezeLegacyBindings':{'records':len(legacy),'changedOrMissingRelativeToGitBytes':len(legacy_git),
            'missingFromGit':legacy_missing, 'requiredEntriesPresentAndMatching':{p:p in legacy_rows and ref(legacy_rows[p]) for p in required_paths}},
    'actualWindowsArchives':{},'protocol':{'releaseRules':'147 §7; 151 §8.33 and stages 6/8','p0m2RelevantExecutions':15,
    'p0m2DistinctCases':13,'repeatedCases':['privacy-bot-disclosure.e2e.js','privacy-failure.browser.e2e.js'],'excluded':['system clipboard copy','Mermaid export'],
    'browserContinuity':'147 requires a real browser check for sidebar continuation of an unfinished index.',
    'gateIndependence':'SR8 can qualify final-tree integrity and regression with independent review and primary acceptance. SR1/SR2/SR5 still require their own resolution.'}}
for variant,archive in [('slim',args.slim),('full',args.full)]:
    expected=accepted['variants'][variant]
    with archive.open('rb') as fh: archive_sha=digest(fh)
    assert archive_sha==expected['sha256'] and archive.stat().st_size==expected['bytes']
    with zipfile.ZipFile(archive) as z:
        files={name for name in z.namelist() if not name.endswith('/')}
        assert len(files)==expected['files']
        manifest='resources/gemma2/portable-lock.json'
        lock_raw=z.read(manifest)
        lock=json.loads(lock_raw)
        locked={item['file']:(item['bytes'],item['sha256']) for item in [*lock['sourceBindings'],*lock['licenseBindings'],lock['node']]}
        for key,base in [('assets',lock['assetsRoot']),('runtimeInventory',lock['runtimeRoot']+'/node_modules')]:
            for item in lock[key]:
                member=base+'/'+item['path']
                assert member not in locked
                locked[member]=(item['bytes'],item['sha256'])
        locked[lock['runtimeRoot']+'/package-lock.json']=(z.getinfo(lock['runtimeRoot']+'/package-lock.json').file_size,lock['packageLockSha256'])
        frozen=load(sr7+'slim/package.json')['model']
        assert sha(lock_raw)==frozen['portableLockSha256']
        for name,(size,expected_sha) in locked.items():
            with z.open(name,'r') as fh: assert digest(fh)==expected_sha,name
            assert z.getinfo(name).file_size==size,name
        if variant=='slim':
            census={item['path']:(item['bytes'],item['sha256']) for item in json.loads(gzip.decompress(blob(sr7+'slim/zip-readback.json.gz')))['rows'] if item['kind']=='file'}
        else:
            entries=(json.loads(line) for line in gzip.decompress(blob(sr7+'full/archive-inventory.jsonl.gz')).splitlines())
            census={item[0]:(item[2],item[6]) for item in entries if item[1]=='file'}
        assert set(census)==files
        model_members=sorted(n for n in files if n.startswith('resources/gemma2/'))
        for name in set(model_members)-set(locked):
            with z.open(name,'r') as fh: assert digest(fh)==census[name][1]
        assert all(census[n]==data for n,data in locked.items())
        matches={}; mismatch=[]
        for prefix in ['app/','semantic-runtime/','runtime/node/']:
            names=sorted(n for n in files if n.startswith(prefix) and product+n in blobs)
            for name in names:
                fingerprint=sha(blob(product+name))
                if fingerprint!=census[name][1]:mismatch.append(name)
            matches[prefix]=len(names)
        assert not mismatch,mismatch
        ss=load(sr7+'full/distributed-full-source-binding.json') if variant=='full' else {}
        if ss:
            nested_member=next(name for name in files if name.endswith('/opencv-windows-ffmpeg-source-sidecar.zip'))
            with z.open(nested_member) as stream:
                assert digest(stream)==accepted['ordinaryFullSourceArchive']['sha256']
            with z.open(nested_member) as stream, zipfile.ZipFile(stream) as inner:
                for item in ss['releaseBlobs']:
                    payload=z.read(item['zip']) if 'zip' in item else inner.read(item['innerMember'])
                    assert sha(payload)==item['sha256'] and payload==blob(item['git'])
        out['actualWindowsArchives'][variant]={'name':archive.name,'bytes':archive.stat().st_size,'sha256':archive_sha,'files':len(files),
              'allGemmaMembersRehashed':len(model_members),'profileLockSha256':sha(lock_raw),'declaredAssetRows':len(lock['assets']),
              'declaredRuntimeRows':len(lock['runtimeInventory']),'declaredImplementationRows':len(lock['sourceBindings']),
              'declaredNoticeRows':len(lock['licenseBindings']),'nodeSha256':lock['node']['sha256'],'sourceGitBlobMatches':matches,
              'sourceMethod':'Packaged app/runtime digests compared with candidate Git blobs through the exact archive inventory. Actual model, runtime dependencies, profile and Node streamed to CRC-checked EOF.',
              'ordinaryFullReleaseBlobsReadDirectly':len(ss.get('releaseBlobs',[])), 'weightSha256':frozen['weightSha256']}
        if variant=='slim':
            out['provenanceBoundaries']={'profileVendorRuntimeDeclaration':lock['payload']['vcRuntimeOfflineRedistribution'],
                'portableLockExactGoogleConversionAncestor':lock['provenance']['exactGoogleConversionAncestor'],
                'communityModelRevision':lock['provenance']['communityRevision'],
                'slimMsvcRuntimeFiles':sorted(n for n in files if any(s in n.lower() for s in ('vcruntime','msvcp140'))),
                'semantics':'Source identity, hashes and shipped notices verified. Separate SR1 provenance or redistribution approval is pending.',
                'packageScope':'Windows x64 Slim and ordinary Full. Initial package launch/browser observations and repeat receipts retained in SR7.'}
cat.stdin.close()
assert cat.wait()==0
out['conclusion']='PASS_IDENTITY_AND_HISTORICAL_RECEIPT_CROSSCHECK'
out['independentScope']='Read-only Git and ZIP verification, independent of release-gate generator. Fresh SR8 E2E, full fast and primary acceptance are reviewed separately.'
args.output.write_text(json.dumps(out,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(commit,[(k,v['allGemmaMembersRehashed']) for k,v in out['actualWindowsArchives'].items()],len(legacy),len(legacy_git))
