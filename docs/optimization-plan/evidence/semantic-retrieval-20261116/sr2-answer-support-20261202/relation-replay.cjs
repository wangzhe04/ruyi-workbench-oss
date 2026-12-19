'use strict';
// Query-conditioned development contrast. Both query vectors compare with the same source window.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const harness = path.resolve(__dirname, '../../../../../dev-harness/semantic');
const {withRuntime, encode, chunks, dot, summarize} = require(path.join(harness, 'paired-reference-replay.cjs'));
const {fieldIndex, candidates} = require(path.join(harness, 'hybrid-field-replay.cjs'));
const {anchors} = require(path.join(harness, 'admission-dev-corpus.cjs'));
const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex');

const interrogativeEn = /\b(?:how\s+(?:many|much|long|far|often|large|wide|tall|old)|which|what|when|where|why|how|who|whose|whom|whether)\b/giu;
const attributeEn = /\b(?:amount|quantity|number|count|price|cost|fee|duration|length|width|height|size|date|time|deadline|location|address|place|venue|owner|person|name|material|colou?r|flavo[u]?r|brand|manufacturer|author|status|permission|allowed|permitted|prohibited|minutes?|seconds?|hours?|days?)\b/giu;
const interrogativeZh = /什么时候|什么地方|为什么|有没有|有多少|叫什么|是哪(?:位|个|种|家|天|里|儿)|多少(?:个|条|件|位|天|小时|分钟|秒|次|人)?|几(?:个|条|件|位|天|小时|分钟|秒|次|人)|什么|哪(?:位|个|种|家|天|里|儿)|如何|怎么|多久|是否|能否|谁|何时|何处|多(?:宽|长|高|重|大)|[吗呢](?=[？?。！!]|$)/gu;
const attributeZh = /数量|数目|价格|费用|时长|长度|宽度|高度|尺寸|日期|时间|期限|位置|地点|地址|负责人|姓名|名字|材质|材料|颜色|口味|品牌|厂家|制造商|作者|状态|许可|获准|允许|禁止|分钟|小时|秒钟/gu;

function topicQuery(query) {
  const normalized = query.normalize('NFKC');
  const deleted = normalized.replace(interrogativeEn, ' ').replace(attributeEn, ' ')
    .replace(interrogativeZh, '').replace(attributeZh, '');
  if (normalized === deleted) return null;
  const result = deleted.replace(/\s+/gu, ' ').replace(/^[\s,，;；:：.!?。？！]+|[\s,，;；:：.!?。？！]+$/gu, '').trim();
  return (result.match(/[\p{L}\p{N}]/gu) || []).length >= 2 ? result : null;
}
async function encodedQueries(runtime, texts) {
  const derived = texts.map(topicQuery);
  const distinct = [...new Set([...texts, ...derived.filter(Boolean)])];
  const embeddings = await encode(runtime, 'query', distinct);
  const byText = new Map(distinct.map((value,i) => [value, embeddings[i]]));
  return texts.map((value, i) => ({original:byText.get(value), topic:byText.get(derived[i])}));
}
function rankedPool(documents, vectors, questions, runs, refs, methods) {
  const index = fieldIndex(documents);
  assert.equal(index.fields.reduce((s,f) => s+f.windows.length,0), vectors.length);
  return questions.map((question,i) => {
    const {original, topic} = runs[i];
    const cosines = vectors.map(v => dot(original,v));
    const fields = candidates(index, question, cosines);
    const center = topic ? refs.reduce((s,v) => s+dot(original,v)-dot(topic,v),0)/refs.length : 0;
    let start=0;
    const eligible=[];
    for (const [j,field] of fields.entries()) {
      const end=start+index.fields[j].windows.length;
      if (field.cosine>=.70 && field.semanticRank<=10 && field.strict) {
        let best=start;
        for (let k=start+1;k<end;k++) if (cosines[k]>cosines[best]) best=k;
        assert.equal(field.cosine,cosines[best]);
        const delta=topic ? field.cosine-dot(topic,vectors[best]) : 0;
        eligible.push({id:field.id,score:field.adjusted,delta,centered:delta-center});
      }
      start=end;
    }
    const out={rewritten:Boolean(topic)};
    for (const method of methods) {
      const list = eligible.filter(row => !topic || (method!=='rawPositive' || row.delta>0)
        && (method!=='centeredPositive' || row.centered>0));
      const score = row => row.score+(method==='centeredSoft'?row.centered:0);
      out[method]=list.sort((a,b)=>score(b)-score(a)||b.score-a.score).slice(0,5).map(r=>r.id);
    }
    return out;
  });
}
function gradeDevelopment(queries, results, method) {
  const metrics={};
  queries.forEach((q,i) => {
    for (const key of ['all',q.group+'/'+q.kind]) {
      const m=metrics[key] ||= {positives:0,hits:0,reciprocalSum:0,negatives:0,falsePositives:0};
      const ids=results[i][method];
      if(q.kind==='positive') {
        m.positives++;
        const rank=ids.findIndex(id=>q.relevant.includes(id))+1;
        if(rank){m.hits++;m.reciprocalSum+=1/rank;}
      } else {
        m.negatives++;
        if(ids.length)m.falsePositives++;
      }
    }
  });
  for (const m of Object.values(metrics)) {
    m.mrr5=m.positives ? +(m.reciprocalSum/m.positives).toFixed(5) : null;
    delete m.reciprocalSum;
  }
  return metrics;
}
async function main(pkg, corpusPath, scope, output) {
  assert.ok(['paired','development'].includes(scope));
  const protocol = fs.readFileSync(path.join(__dirname,'relation-protocol.json'));
  const methods=JSON.parse(protocol).policies;
  const paired=scope==='paired';
  const input=paired?path.join(__dirname,'../152-admission-dev/relation-development-pairs.json'):path.resolve(corpusPath);
  const bytes=fs.readFileSync(input);
  const fixtureSha256=sha(bytes);
  assert.equal(fixtureSha256,paired?'22c72de33d79c26d8121df5ed64288ae48e7b12e37db4f4a99ed60a092e7d1a2':'63a03095d788dbf4cb0275037145cb6584cb971501f42ccd9999456d55e89dc3');
  const data=paired?JSON.parse(bytes.toString().replace(/^\uFEFF/,'')):require(input);
  const questions=paired?data.map(item=>item.query):data.queries.map(q=>q.text);
  assert.equal(questions.length,paired?32:268);
  await withRuntime(pkg, async(runtime,ready,serverSha256)=>{
    const runs=await encodedQueries(runtime,questions);
    const refs=await encode(runtime,'document',anchors);
    const report={scope,fixtureSha256,protocolSha256:sha(protocol),scriptSha256:sha(fs.readFileSync(__filename)),
      selectorSha256:sha(fs.readFileSync(path.join(harness,'hybrid-field-replay.cjs'))),
      modelFingerprint:ready.modelFingerprint,serverSha256,anchorsSha256:sha(JSON.stringify(anchors)),
      questions:questions.length,transformed:runs.filter(r=>r.topic).length};
    async function rank(documents) {
      const vectors=await encode(runtime,'document',chunks(documents));
      return rankedPool(documents,vectors,questions,runs,refs,methods);
    }
    if (paired) {
      const pool=type=>data.map((item,i)=>({id:'field-'+i,text:item[type]}));
      const yes=await rank(pool('positive')), no=await rank(pool('negative'));
      report.methods=Object.fromEntries(methods.map(method=>{
        const rows=data.map((item,i)=>({index:i,direction:item.category.split('/')[0],
          rewritten:Boolean(runs[i].topic),positiveRank:yes[i][method].indexOf('field-'+i)+1,negativeHitCount:no[i][method].length}));
        return [method,{all:summarize(rows),rows}];
      }));
    } else {
      const results=await rank(data.documents);
      report.methods=Object.fromEntries(methods.map(method=>[method,gradeDevelopment(data.queries,results,method)]));
    }
    fs.writeFileSync(output,JSON.stringify(report,null,2)+'\n',{flag:'wx'});
    for(const [name,score] of Object.entries(report.methods))console.log(name,score.all);
  });
}
main(...process.argv.slice(2)).catch(error=>{console.error(error);process.exitCode=1;});
