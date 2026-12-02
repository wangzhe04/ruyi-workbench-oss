'use strict';
// Development ablation on the published ten-field selector, before taking the final five.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const crypto = require('node:crypto');
const {fieldIndex,candidates,rank,policies} = require('./hybrid-field-replay.cjs');
const {requirements} = require('./admission-source-evidence.cjs');
const {withRuntime,encode,chunks,dot} = require('./paired-reference-replay.cjs');

const root = path.join(__dirname,'../../docs/optimization-plan/evidence/semantic-retrieval-20261116');
const sha = value => crypto.createHash('sha256').update(value).digest('hex');
const hash = {fixture:'63a03095d788dbf4cb0275037145cb6584cb971501f42ccd9999456d55e89dc3',
  matrix:'002b825765a69708234ec680d02d1c8619cfab386feb2c864de68843dbae740b',
  pairs:'22c72de33d79c26d8121df5ed64288ae48e7b12e37db4f4a99ed60a092e7d1a2'};
const segmenter = new Intl.Segmenter('zh',{granularity:'word'});
const normalize = text => text.normalize('NFKC').toLowerCase();
const terms = text => [...segmenter.segment(normalize(text))].filter(t=>t.isWordLike).map(t=>t.segment);
const unavailable = /(?:尚未|还没|没有|没|未)(?:有)?(?:明确|正式)?(?:记录|确认|确定|写明|登记|填写|填|写|决定)|待定|待确认|不详|未知|空着|\b(?:unknown|unconfirmed|unrecorded|undetermined|pending|unspecified|undecided|blank)\b|\b(?:no|without)\s+(?:written\s+)?(?:record|decision|confirmation)\b|\b(?:not|never)\s+(?:yet\s+)?(?:recorded|entered|decided|specified|determined|confirmed|filled|documented|known)\b/iu;
const denied = /禁止|不允许|不得|不能|不准|不可以|\bnot allowed\b|\b(?:prohibited|forbidden|denied|cannot)\b/iu;
const affirmed = /允许|获准|准许|可以|\b(?:permitted|allowed|approved|authorized)\b/iu;
const copula = /(?:为|是|叫|由|设在|定在|安排在|[:=])\s*[\p{L}\p{N}]{1,}|\b(?:is|was|are|were|named|called|by|at|in|on)\s+(?:the\s+)?[\p{L}\p{N}]{2,}/iu;
const slots = [
  {ask:/几点|何时|什么时候|哪天|\bwhen\b/iu, label:/时间|日期|时刻|\b(?:date|time|schedule)\b/iu,
    value:/星期[一二三四五六日天]|周[一二三四五六日天]|[一二三四五六七八九十\d]+[点時时]|\b(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday|noon|midnight)\b|\b\d{1,2}:\d{2}\b/iu},
  {ask:/哪里|哪儿|何处|哪个地点|什么位置|\bwhere\b/iu,label:/地点|地址|位置|场地|\b(?:location|address|place|venue|site)\b/iu,value:copula},
  {ask:/谁|哪位|何人|负责人|联系人|\b(?:who|whom|whose)\b/iu,label:/人选|负责人|联系人|姓名|交给|送给|\b(?:name|owner|contact|person|assignee|by)\b/iu,value:copula},
  {ask:/材质|材料|\bmaterial\b|\bmade (?:of|from)\b/iu,label:/材质|材料|制成|制的|\b(?:material|made|fabric)\b/iu,value:copula},
  {ask:/颜色|\bcolou?r\b/iu,label:/颜色|\bcolou?r\b/iu,value:copula},
  {ask:/口味|\bflavou?r\b/iu,label:/口味|\bflavou?r\b/iu,value:copula},
  {ask:/型号|\bmodel\b/iu,label:/型号|\bmodel\b/iu,value:copula},
  {ask:/品牌|牌子|\bbrand\b/iu,label:/品牌|牌子|\bbrand\b/iu,value:copula}
];
const polarityQuestion = /允许|获准|准许|可以|禁止|\b(?:permitted|allowed|prohibited|forbidden|authorized|authorised)\b/iu;
const countLabel = /数量|长度|时长|金额|价格|费用|人数|总数|多少|几[个位张名人天小分秒行]|\b(?:number|amount|quantity|count|duration|length|price|cost|total|many|much)\b/iu;
const generic = new Set(terms('where when who whom whose color colour flavor flavour model brand material materials time place address quantity cost price permit allowed originally final finally last this that it they them did please tell exactly 什么 时候 时间 地点 哪儿 哪里 多少 是否 原来 最终 最后 答案 记录 告诉 请 关于').concat(['how','what','which','why','was','the','is','of','it','and','to','for','did','are','this','do','a','an','can','能','的','是','了']));

function classify(question, visible, index) {
  const need = requirements(question), ask = normalize(question);
  const dimensions = slots.filter(s=>s.ask.test(ask));
  const permission = polarityQuestion.test(ask);
  const expectedMissing = unavailable.test(ask);
  const topicTerms = [...new Set(need.relation.topic)].filter(t=>!generic.has(t) && (index.df.get(t) || Infinity) <= index.fields.length / 4);
  const subject = [...need.ids,...need.relation.names];
  let supported = false, contradicted = false;
  for (const sentence of visible) {
    for (const clause of normalize(sentence).split(/[,，；;]|但是|而是|\b(?:but|whereas)\b/u)) {
      const wordSet = new Set(terms(clause));
      if (subject.length ? !subject.every(t=>clause.includes(t)) : !topicTerms.some(t=>wordSet.has(t))) continue;
      const durationQuery = /多久|时长|多长时间|\b(?:how long|duration)\b/iu.test(ask);
      const durationUnit = /小时|分钟|秒|天|星期|周|年|\b(?:seconds?|minutes?|hours?|days?|weeks?|months?|years?)\b/iu;
      const quantity = !!need.number?.test(clause) && (!durationQuery || durationUnit.test(clause)), typedAttribute = need.attrs.some(pattern=>pattern.test(clause));
      const labels = dimensions.filter(slot=>slot.label.test(clause));
      const explicitPolarity = permission && (denied.test(clause) || affirmed.test(clause));
      const relevantSlot = quantity || typedAttribute || labels.length > 0 || explicitPolarity
        || (!!need.number && countLabel.test(clause));
      if (!relevantSlot) continue;
      if (unavailable.test(clause)) {
        if (expectedMissing) supported = true;
        else contradicted = true;
      } else if (!expectedMissing && (quantity || typedAttribute || explicitPolarity || labels.some(s=>s.value.test(clause)))) {
        supported = true;
      }
    }
  }
  return supported === contradicted ? 'unknown' : supported ? 'support' : 'contradiction';
}
const methods = ['baseline','dropContradictions','onlySupport','onlyIfTyped'];
function select(index, question, scores) {
  const rows = candidates(index,question,scores);
  let start = 0;
  const eligible = {support:0,contradiction:0,unknown:0};
  for (const [i,row] of rows.entries()) {
    const windows = index.fields[i].windows;
    if (row.strict && row.semanticRank <= 10) {
      let best=0;
      for (let k=1;k<windows.length;k++) if(scores[start+k]>scores[start+best]) best=k;
      row.verdict=classify(question, windows[best].clauses, index);
      eligible[row.verdict]++;
    }
    start+=windows.length;
  }
  const base = policies.find(p=>p.name==='semantic-local');
  const need = requirements(question);
  const typed = Boolean(need.number || need.attrs.length || slots.some(slot=>slot.ask.test(question)) || polarityQuestion.test(question));
  const baseline = rank(rows,0,base);
  const onlySupport = rank(rows.filter(r=>r.verdict==='support'),0,base);
  return {eligible, typed, baseline,
    dropContradictions:rank(rows.filter(r=>r.verdict!=='contradiction'),0,base),
    onlySupport, onlyIfTyped:typed ? onlySupport : baseline};
}
function tally(rows) {
  const positive=rows.filter(r=>r.positive), negative=rows.filter(r=>!r.positive);
  return {positive:positive.length, hits5:positive.filter(r=>r.rank>0).length,
    mrr5:positive.length ? Number((positive.reduce((n,r)=>n+(r.rank?1/r.rank:0),0)/positive.length).toFixed(5)) : null,
    negative:negative.length, falsePositives:negative.filter(r=>r.hits).length};
}
function productRows(queries,selections,method) {
  return queries.map((q,i)=>{
    const picked=selections[i][method];
    return {positive:q.kind==='positive',hits:picked.length,rank:picked.findIndex(id=>q.relevant.includes(id))+1};
  });
}
async function main(fixture,pkg,output) {
  const matrixBytes=fs.readFileSync(path.join(root,'152-admission-dev/scores.json.gz'));
  assert.equal(sha(matrixBytes),hash.matrix);
  assert.equal(sha(fs.readFileSync(fixture)),hash.fixture);
  const matrix=JSON.parse(zlib.gunzipSync(matrixBytes)), saved=matrix.pools.find(p=>p.name==='v7-r3');
  const corpus=require(path.resolve(fixture)), index=fieldIndex(corpus.documents);
  assert.deepEqual(index.fields.flatMap(f=>f.windows.map(w=>w.id)),saved.windows);
  const selections=corpus.queries.map((q,i)=>{
    assert.deepEqual([q.kind,q.group,q.relevant],[saved.queries[i].kind,saved.queries[i].group,saved.queries[i].relevant]);
    return select(index,q.text,saved.queries[i].scores);
  });
  const development = {};
  for(const method of methods) {
    const rows=productRows(corpus.queries,selections,method);
    const groups=Object.fromEntries([...new Set(corpus.queries.map(q=>q.group))].map(g=>[g,tally(rows.filter((_,i)=>corpus.queries[i].group===g))]));
    development[method]={all:tally(rows),groups};
  }
  const fixtureFile=path.join(root,'152-admission-dev/relation-development-pairs.json');
  const bytes=fs.readFileSync(fixtureFile);assert.equal(sha(bytes),hash.pairs);
  const pairs=JSON.parse(bytes.toString().replace(/^\uFEFF/,''));
  await withRuntime(pkg,async (runtime,ready,serverSha256)=>{
    const vectorsQ=await encode(runtime,'query',pairs.map(p=>p.query));
    const pools={};
    for(const kind of ['positive','negative']) {
      const docs=pairs.map((p,i)=>({id:'field-'+i,text:p[kind]})), docsIndex=fieldIndex(docs);
      const vectors=await encode(runtime,'document',chunks(docs));
      pools[kind]=pairs.map((p,i)=>select(docsIndex,p.query,vectors.map(v=>dot(vectorsQ[i],v))));
    }
    const paired={};
    for(const method of methods) {
      const rows=pairs.map((p,i)=>({i,group:p.category.split('/')[0],
        rank:pools.positive[i][method].indexOf('field-'+i)+1,negativeHits:pools.negative[i][method].length}));
      const sumSubset=xs=>({n:xs.length,hits5:xs.filter(r=>r.rank).length,
        falsePositives:xs.filter(r=>r.negativeHits).length,pairedCorrect:xs.filter(r=>r.rank && !r.negativeHits).length});
      paired[method]={all:sumSubset(rows),groups:Object.fromEntries([...new Set(rows.map(r=>r.group))].map(g=>[g,sumSubset(rows.filter(r=>r.group===g))])),rows};
    }
    const sumVerdicts=qs=>qs.reduce((acc,q)=>{for(const key of Object.keys(acc))acc[key]+=q.eligible[key];return acc;},{support:0,contradiction:0,unknown:0});
    const out={scriptSha256:sha(fs.readFileSync(__filename)),...hash,pairedFingerprint:ready.modelFingerprint,serverSha256,
      developmentFingerprint:matrix.fingerprint,development,paired,
      routedToStrict:{development:selections.filter(q=>q.typed).length,pairs:pools.positive.filter(q=>q.typed).length},
      eligibleVerdicts:{development:sumVerdicts(selections),positivePool:sumVerdicts(pools.positive),negativePool:sumVerdicts(pools.negative)}};
    fs.writeFileSync(output,JSON.stringify(out,null,2)+'\n',{flag:'wx'});
    for (const m of methods) console.log(m,development[m].all,paired[m].all);
  });
}
if (require.main===module) main(...process.argv.slice(2)).catch(e=>{console.error(e);process.exitCode=1;});
