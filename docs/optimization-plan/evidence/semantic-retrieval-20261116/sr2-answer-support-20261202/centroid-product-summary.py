"""Summarize two provenance-matched session-search ledger runs. Inputs contain consumed development material."""
import collections
import gzip
import hashlib
import json
import sys
from pathlib import Path

def read(file):
    buf=file.read_bytes()
    return json.loads(gzip.decompress(buf) if file.suffix=='.gz' else buf)

def sha(file):
    return hashlib.sha256(file.read_bytes()).hexdigest()

def total(items,key):
    return sum(r[key] for r in items) if all(r[key] is not None for r in items) else None

def tally(items):
    pos=[r for r in items if r['kind']=='positive']
    neg=[r for r in items if r['kind']=='negative']
    return dict(positive=len(pos),hits5=sum(bool(r['rank']) and r['complete'] for r in pos),
                mrr5=round(sum(1/r['rank'] for r in pos if r['rank'] and r['complete'])/len(pos),5) if pos else None,
                negative=len(neg),falseAnswers=sum(r['complete'] and bool(r['count']) for r in neg),
                correctEmpty=sum(r['complete'] and not r['count'] for r in neg),incomplete=sum(not r['complete'] for r in items),
                queryCalls=sum(r['queryCalls'] for r in items),queryTexts=total(items,'queryTexts'),
                queryCallsHistogram=dict(collections.Counter(r['queryCalls'] for r in items)),documentTexts=total(items,'documentTexts'))

def project(data):
    pair=data['mode']=='pairs'
    rows=[]
    for i,q in enumerate(data['queries']):
        for a,b in ([('positive','positivePool'),('negative','negativePool')] if pair else [('development','candidates')]):
            audit=data['encodes'][a][i]
            ids=[c['id'] for c in q[b]]
            target=[q['target']] if pair else q['relevant']
            group=q['group']
            rows.append(dict(i=i,pool=a,group=group,kind=a if pair else ('positive' if q['kind']=='positive' else 'negative'),
                             rank=next((n for n,c in enumerate(ids,1) if c in target),0),count=len(ids),
                             resultSha256=hashlib.sha256(json.dumps(q[b],ensure_ascii=False,sort_keys=True).encode()).hexdigest(),
                             complete=audit['coverage']=='complete',**audit))
    return rows

def summarize(rows,paired):
    data=tally(rows)
    if paired:
        byI=collections.defaultdict(dict)
        for r in rows:
            byI[r['i']][r['pool']]=r
        data['pairedCorrect']=sum(1 for pair in byI.values() if pair['positive']['complete'] and pair['positive']['rank']
                                  and pair['negative']['complete'] and not pair['negative']['count'])
    return data

def main(raw,dest,archived):
    dest.mkdir(parents=True,exist_ok=True)
    summary={}
    allrows={}
    reference=read(archived)
    samples=reference['samples']
    for mode in ['pairs','dev']:
        staged={}
        for version in ['baseline','final']:
            file=raw/('centroid-'+version+'-'+mode+'.json')
            if mode=='dev' and version=='baseline':
                file=archived
                informed=read(raw/'centroid-final-dev.json')
                data={key:reference.get(key) for key in ['serverSha256','model','fixtureSha256','runnerSha256','nodeSha256','lockSha256']}
                assert len(samples)==len(informed['queries'])==268 and reference['completed']
                assert reference['fixtureSha256']==informed['fixtureSha256']
                rows=[]
                for i,(a,q) in enumerate(zip(samples,informed['queries'])):
                    assert (a['group'],a['kind'])==(q['group'],q['kind'])
                    rows.append(dict(i=i,pool='development',group=q['group'],kind='positive' if q['kind']=='positive' else 'negative',
                        rank=a['rank'],count=a['hits'],complete=a['coverage']=='complete',policyId=a.get('policy'),
                        resultSha256=None,queryCalls=len(a['encodeMs']),queryTexts=None,documentTexts=None))
            else:
                data=read(file); rows=project(data)
            allrows[version,mode]=rows
            grouped={g:summarize([r for r in rows if r['group']==g],mode=='pairs') for g in sorted({r['group'] for r in rows})}
            staged[version]={'ledgerSha256':sha(file),**{key:data[key] for key in ['serverSha256','model','fixtureSha256','runnerSha256','nodeSha256','lockSha256']},
                             'totals':summarize(rows,mode=='pairs'),'groups':grouped,'policies':dict(collections.Counter(r['policyId'] or 'none' for r in rows))}
            f=dest/('centroid-product-'+version+'-'+mode+'-rows.json.gz')
            f.write_bytes(gzip.compress((json.dumps(rows,separators=(',',':'))+'\n').encode(),mtime=0))
        old=allrows['baseline',mode]; new=allrows['final',mode]
        assert len(old)==len(new) and all(a['i']==b['i'] and a['pool']==b['pool'] for a,b in zip(old,new))
        changes=[dict(i=b['i'],pool=b['pool'],group=b['group'],kind=b['kind'],baselineRank=a['rank'],finalRank=b['rank'],
            baselineCount=a['count'],finalCount=b['count']) for a,b in zip(old,new) if (a['rank'],a['count'])!=(b['rank'],b['count']) or (a['resultSha256'] is not None and a['resultSha256']!=b['resultSha256'])]
        summary[mode]={**staged,'changes':changes,'queryCallsDifferences':sum(a['queryCalls']!=b['queryCalls'] for a,b in zip(old,new))}
    summary['baselineDevSource']='Archived a8306ff0 quality-warm receipt. Query calls per request are encodeMs sample counts; unobserved text or document counts are null. Development changes compare rank and count. Pair changes additionally compare IDs and snippets.'
    out=dest/'centroid-product-summary.json'
    out.write_text(json.dumps(summary,indent=2)+'\n',encoding='utf8',newline='\n')
    for mode in ['pairs','dev']:
        for version in ['baseline','final']:
            print(mode,version,summary[mode][version]['totals'])
        print('Changed results',len(summary[mode]['changes']))

if __name__=='__main__':
    main(*(Path(f) for f in sys.argv[1:]))
