// In-memory semantic primitives. The host owns runtime availability and authorization.
const SemanticRetrieval = ((crypto) => {
const scoreEvidenceRecords=new WeakMap(),scoreEvidenceModel='sha256:1e27f73137a2b2a0b92582d1755352952bcd296da4648d6c99017ca110d56e73';
const gemmaVectorSpace='sha256:e761ff886bb020cf113fd75b6ce37d0a9f3ec1bd9824db788597d6d8830e8f64';
// Mean of 32 unit document vectors in the locked D5 space. The mean is not normalized.
const sessionReferenceBase64 = 'onXrO3XbsLxk84a8xnGdvDClqrxoMpQ8mwqJPDYZIzybkoy6Q5v0vWPloTsTRiS8hi7IOkzFFDzpIfM81a40vHW1LD0p/027Q8axPBuQlTs//bG8ChPPvDC7Lrz41Qc89IQqvVOvJzzpBMc8+JbMu5uehbwC8D4+ZBSpvDSMP7zEMPY8gZN4vCRSez1RNKm7Z7UOurL7VrtPX+88tGhvvK8CbLvprHQ8yYi2vLV71jxfLiI75c9qPHIuiLzWICu8pH+/vN0HizxvXMk82WPgvMCSw7yBmHo8N/VFO5V1XjzHrMG8eUZPvE3OMrwiQZE8J/KKO+URbrvis+S6jaqLPLG/4LuL4gw9zMDjPLPWK7zRhno8M//pPDit7bsKUi28PKrcPK6CLz2T7228C1r2vKBDbL213yk8aXD3ukNWO7x5v8q7VBiROW6rizxwreI7tK2VPEVUz7yitSm8DA2pPK+dYb10H148odQmPe55OTwd3ue7oYmWO6TcdLz0rLK8K0rCPGmAkDy3l168pOuxPFkSJbyRNwC8lXsWvJLkmDySo5+7gYoiPMQkU7xwzyY8BgokPA4SKLzNs2I8HO2VvrXlvLzmewo9KGHwO4CPrz58v1Y8RIeNvAT0VDy5bbw8kzOwO6j5PT1Y5Ns8FoL4u96nW7zBDTq845gUPS/6EroWKk28X2NHvAkUHzzRn3+8GA6IPKZ6lzzyF9K772oHvfGNaDy20EG8NqViPVnIGr0k1DY6D0XSu2em5TuRoOG6jZ/Hu7jwRz3Gfd47G1MmvAMBIzx8QZS8yumuvN7UuTzhmgm9fI5UvD6FQLuTSuo7gLh5PK24oby4kIE8GcBLOxoTNTwAPQo7L/nzu3utj7uj7YC8kGW0Oy98v7yPuKW7z1pUOfmFBD2Km6W8mtnVO2Tl/7zzmq08jff/PHT1jjwnQqO8x4syvPS3oTwLlRC8cJPJussdEL1lzlQ81YZVvHmrVrvL3WA8NyIEPGcylrxNsri84qJEu9CITbw2p8q56lDLPBVX5bzVj4+8ZlmTPO5tGD0Qh3u8blpOO+bkqTwrQsc88KvTvNDlkLo/nkw8Ku4dvarDdjwNigS8EMARPNgmXzzaBoc7yRokPT8x5Lw3lcI7yD2EPFXJJrxpYfI8I06yOj7LpT1b/Ty9OLrRvLp2/TukKSK86s8+PXRcIbzNC+q8VtSSvIG/SD0hTeo8Rp8QPGXZGD24ila8X4eXO3rgsjzhRC29HnmOPYaM9TvLVRy9885JvIORpDykNcI8xqlOvRfrHDxD+5W8MvNNPI69oDwEoca82QHlO/+sATyPGwQ8bxUqPGlnsTytXtA7xpGBunux5rx89SY80ysBPDJ6kjxJBXA7g5xPO/tgkTxM6a68AsSDPKz2lbqBnHM7fbbYOghwbjzlcfI74ecCOgbGIrzDbWu8cDKVO48aTTxe7M87eMn3utw8vjrefME8vajWOSFWKzpZpG+7FD+SvJ+I8Tn6d1Q8uKMMvOYypDshy687acUkPN+cBLzechI8iuNcPJUm3rvqDz48GZzpu79uiDyNfue7o+ysNVrgxjzIBUe8SY3JPOdDNjykUhq855aOPOr8uTw/vzO741gBva1EzTwhWYg85wSau5Glg7sB0le8xVOCvA/Q77zbYku8dOOru5DpPLwhayo8OGSgPBYSsLzuKro7pniiuu7DkL2P+qe8cOlsPJuZGbwpJE683B6buwCD4zwDdoW6cxECuSEi6bpRgxw8eVQuPEp1+bpfPJy7i46vPP4Lczy2UdQ78iDhOzYLtzx0GKQ86t1Pu6BjLbvpEBu+iC7OO2WyLDw5EIu85XYuPFnoILwHWgU8KmT4ui52XTysxl68XlPFPOdeVzwwStM7pMQTvDerIrtrrzQ8vttKOueCnLuH/yg8yU+6vBfkhjwTJks8Wsj+Ow7B5LvQY648JVFUvOJB4DsWDFI8/PBzvEPPkbwttTQ8sg6BuyUQXjw4o7i7eLiMO+iKlTw9wAm82MQDvEa1dT2l8xI7w9LeOzatqDyNHus76TpyPEC1iztoPL48ZqqlO5itqztmx9c8Ny3/OcvwoD46UOG8FQH3O3URtztNCGg8L8Rxu4kqEzt97i+8Vj/SvEp56by1z4W7Qc92PDFcNjw4qyW8KlVaPPdvwDw2voC8UldqvKGSYrvXu2W84arTvP5RZzwCR3y7q8TFvOYRiDveTHa7GzMMvYAtjrwtOrQ7DQUCOxjm+bp9SKi76nUWvKKJwDxWhhi8bew+O4EVF7wJZhY8fUlqvKBEwzx1FtA5w6xIvM4Hszv00lU8TB13u067uDx1thS7sZn+uv3aMDz3Dpe7Da39vFH5pLkq3L28MdnCu/vb6bv5U2i8Z66pvEu1ETunNic9yorVO1PhOztt/to7lX1dO81TabujULK8I4tXu2mcjbwTJjc8NknwPH4Mlju5gsC8A/WXvCF62rtlsdc8mBTHvCVNKrzfpHo8a5oxvGIWFzzrKAW9tsOIPOM9U7uRJAu99ZoevJvMSTw0TNM7h0wbPB62mbzSqgK8eb2ruRTzhLwM/0w8GUbzvHasezwPk3q8V7jjO3glgLlX1UU6mOXpu4qqxLzSDfW6QvfJu1k637vxIwY88wDeO5O3MTyM6XS88UifvLx26bsZWsW8E8yiPFjnHjsEmuC53txVuYLX2buVqbw8fP4Vvj9X0rsLGJM8BAZYO9dxozx55gw9hdR7PF4QbjzMqRS8al1DPGNL4zpJZrE7L8QMvaTlm7zPXtA8jm0EPU3+HbyvUI87NXunPNQ7SbzroU27rUtFu9WvnbvIRjK7azJzPMhqXLtXsZm7qeQovSEQrLqc7c87WrsgvNi8vTufECA8WZ33PFetgrsLwX480YhwvG8tm7sMBWu6BR//POx7kryd7747ttUIPSDgTDo38Bu7qcgKuwQL3bowAIC+UhCVvNZt0rySXLs8u91BvNyXIbx2FjS70vwePc3+RLxgJK28gJelvOT+6LuMNZG8Z+udPOVCUb1wiZo6g+ocPCfn5jwt4pk73Lzhu2iQRD1AhRq8rspePPgfI7wS8ws9r6DlPFQmKLv+x/C7RiI1O2gfIrsmZqi7cESlO9aEhrwSBEa7xtgWvKzuJT2r+ZS7+gTOOkeyGz1encS7yx3rOvFhhjzts788AyxMO+P1SLtzzBi7ZHH4O7dV8DoxEdu7vmp0OxnMS7syb328F6GJu6nfqLyFH+67TR5Qu6zXIbzUb0w7wWCaOtdjdLt4GyI8TbG0OaeBmTrEwgI75ZAxOyuEy7yXN3o8dVuaPNUhzDwq6BE84ESSvE1F0zu6GR089hmqPH5mELsMtGm8ac3PuoSuMznDdxk8LofiO+yal7u9xPG7zIUpvLg3Jjy7ZoG8Mt0Ou8n7WbxKdD28d107vI1AFj1oGl47R8GHPJeJAjtxgyc8NZSOvPMvLrzrKxa7uDKzPHYBj7xgXT07WN/2vN96KjlOPhk8Oa9QuBsatLs3bi+8Jv2FO06LxjvMznQ8vF/Du5tpbrvEJYM8shNLPNZsAjwDdS077AYcvPbtrjjGTlQ8QnrBO75kTbtaB+G7Fz4PvE4cB7sz+g+7Cu9ru9fefrv/ywu8XK4vO5+mWDx8uSY8iqulvHz1STwVTy48/HhwvJ6EjzuShF87rBY/u5AUgjyTF6o8mXmcu3LZmDxygKM3Ms98PP9jpLwX4Dg8X6yWvCTEDT25yl+8Ca/Tu8eygTx38K88iH5svHT8XjoOo5G76PC4PFO6FTwIT/c7HoWFvH1VB7yfkJ483eKbu53Z4zve9048VYq0PHP+sDyRxl07xiOtvGBQzTvUqmU7u43XPGnPtTq2coa8a/05vD1DKjmXjHm7H8iGO4B1fTzKbjC7UuRhPuHFIzxfAgM7av+VvBvgbjo89xi70uQyO+XMITwuaFa8pwUOPL+OyLzBtsg6v2qCPIJQjbyaeKa7wjgPPGGTjLwhF0k897JqO/dhgDxF1TQ8Uv8lO1b9K7w6vpQ8vfLBvI9hFDs9mdw6bagpPMIxxDe0Rp07EuCxPHmoGryzlUi7Nq7pO9rvpjziYye6';
let sessionReferenceVector;
const sessionReferenceScores = new WeakMap();
function sessionReferenceMean(queryVector, norm) {
  const cached = sessionReferenceScores.get(queryVector);
  if (cached !== undefined) return cached;
  if (!sessionReferenceVector) {
    const bytes = Buffer.from(sessionReferenceBase64, 'base64');
    sessionReferenceVector = Array.from({length: 768}, (_, i) => bytes.readFloatLE(i * 4));
  }
  const value = queryVector.reduce((sum, v, i) => sum + v * sessionReferenceVector[i], 0) / norm;
  sessionReferenceScores.set(queryVector, value);
  return value;
}
const vectorSpaceFor=model=>model===scoreEvidenceModel?gemmaVectorSpace:null;
const scoreEvidenceInvalid=()=>Error('semantic.score_evidence_invalid');
function scoreEvidenceIdentity(value){if(value===null||['string','boolean'].includes(typeof value)||typeof value==='number'&&Number.isFinite(value))return JSON.stringify(value);if(Array.isArray(value)&&value.length<=64&&value.every(v=>v===null||['string','boolean'].includes(typeof v)||typeof v==='number'&&Number.isFinite(v)))return JSON.stringify(value);throw scoreEvidenceInvalid();}
function scoreEvidenceVector(v){return Array.isArray(v)&&v.length===768&&v.every(Number.isFinite)&&v.some(n=>n!==0);}
function scoreEvidenceCosine(a,b){let dot=0,an=0,bn=0;for(let n=0;n<a.length;n++){dot+=a[n]*b[n];an+=a[n]*a[n];bn+=b[n]*b[n];}return dot/Math.sqrt(an*bn);}
function sealScoreEvidence(result,{query,scopeId,modelFingerprint,docs,identities,queryVector,vectors,encodedTexts,referenceMean,stillCurrent}){ if(!result||typeof result!=='object'||scoreEvidenceRecords.has(result)||typeof query!=='string'||!query.trim()||typeof scopeId!=='string'||!scopeId||modelFingerprint!==scoreEvidenceModel||result.modelFingerprint!==scoreEvidenceModel||!Array.isArray(docs)||!Array.isArray(identities)||identities.length!==docs.length||!docs.every(t=>typeof t==='string')||!Array.isArray(vectors)||vectors.length!==docs.length||!Array.isArray(encodedTexts)||encodedTexts.length!==docs.length||encodedTexts.some((t,n)=>vectors[n]===null?t!==null:typeof t!=='string')||!Array.isArray(result.scores)||result.scores.length!==docs.length||!scoreEvidenceVector(queryVector))throw scoreEvidenceInvalid();
 const scores=vectors.map((v,n)=>{if(v===null){if(result.scores[n]!==null)throw scoreEvidenceInvalid();return null;}if(!scoreEvidenceVector(v))throw scoreEvidenceInvalid();const value=scoreEvidenceCosine(queryVector,v);if(!Number.isFinite(value)||!Number.isFinite(result.scores[n])||Math.abs(value-result.scores[n])>1e-12)throw scoreEvidenceInvalid();return result.scores[n];});
 scoreEvidenceRecords.set(result,Object.freeze({query,scopeId,modelFingerprint,docs:docs.slice(),identities:identities.map(scoreEvidenceIdentity),scores,encodedTexts:encodedTexts.slice(),referenceMean,stillCurrent}));return result;
}
function readScoreEvidence(result,{query,scopeId,modelFingerprint}){const p=scoreEvidenceRecords.get(result);if(!p||!p.stillCurrent()||p.query!==query||p.scopeId!==scopeId||p.modelFingerprint!==modelFingerprint||result.modelFingerprint!==p.modelFingerprint||!Array.isArray(result.scores)||result.scores.length!==p.scores.length||p.scores.some((v,n)=>result.scores[n]!==v))throw scoreEvidenceInvalid();return {docs:p.docs.slice(),identities:p.identities.slice(),scores:p.scores.slice(),encodedTexts:p.encodedTexts.slice(),...(p.referenceMean===undefined?{}:{referenceMean:p.referenceMean})};}
  const searchPolicy=Object.freeze({id:'explicit-scalar-search-v1',modelId:'synthetic-scalar-model',minScore:0.85,structuredIdentifiers:true,purpose:'search-relevance',automatic:null});
  function structuredIdMatches(identifierText) {
    const normalized=String(identifierText).normalize('NFKC').toLowerCase(),matches=[];
    // Validate the complete maximal ASCII identifier token. Searching inside a
    // rejected token would conflate AB-ZZ-91, XY-ZZ-91 and overlong prefixes.
    for(const match of normalized.matchAll(/[a-z0-9_:-]+/g)){
      const token=match[0];let from=0,to=token.length;
      // Boundary separators may be prose punctuation ("OP-12:"). Trim only
      // the two edges; invalid internal segments never restart suffix parsing.
      while(from<to&&!/[a-z0-9]/.test(token[from]))from++;
      while(to>from&&!/[a-z0-9]/.test(token[to-1]))to--;
      const value=token.slice(from,to);if(value.length>256||!/^[a-z][a-z0-9]{1,15}(?:[-_:][a-z0-9]+)+$/.test(value))continue;
      if(!/\d/.test(value.slice(value.search(/[-_:]/)+1)))continue;
      matches.push({value,start:match.index+from,end:match.index+to});
    }
    return matches;
  }
  const structuredIds=text=>[...new Set(structuredIdMatches(text).map(match=>match.value))];
  function assessAdmission(query,docs,scores,{complete=true,minScore=searchPolicy.minScore}={}) {
    const required=structuredIds(query),reasons=[];
    const accepted=scores.map((score,n)=>{
      const reason=!Number.isFinite(score)?'unscored':score<minScore?'low-cosine':required.some(id=>!structuredIds(docs[n]).includes(id))?'identifier-mismatch':'accepted';
      reasons.push(reason);return reason==='unscored'?null:reason==='accepted';
    });
    return{policyId:searchPolicy.id,purpose:searchPolicy.purpose,status:complete?'evaluated':'partial',accepted,reasons,
      features:{minimumCosine:minScore,requiredIdentifiers:required.length},answerability:'not-assessed'};
  }
  function create(runtime, options={}) {
    // Queries cannot evict document vectors. One complete 4096-fragment corpus
    // fits even while another scope/model is being warmed.
    const codecProof=typeof SemanticRuntimeTransportProof!=='undefined'?SemanticRuntimeTransportProof:null;
    const documentLimit=Math.max(4096,Math.min(16384,options.documentLimit||8192)),queryLimit=128;
    const documents=new Map(),queries=new Map();let cacheGeneration=0,codecToken=null,sourceReserveMs=0;
    const clear=()=>{cacheGeneration++;sourceReserveMs=0;documents.clear();queries.clear();};
    // 151 阶段 4A(150 S14):删除一条会话只忘掉它自己的文档向量(调用方在 score 时按行给 owners),查询向量与别的会话不动。
    const forget=owner=>{if(typeof owner!=='string'||!owner)return;for(const [k,row]of documents)if(row.owner===owner)documents.delete(k);};
    if(typeof runtime?.registerCache==='function')runtime.registerCache(clear);
    // Reserve measured call cost before starting another bounded batch. A native
    // deadline still kills its owner; routine tail-budget exhaustion must not.
    const callMsPerText={query:32,document:20};
    const minimumBudget=(role,count,warmSendQuery=false,texts)=>{
      const local=Math.max(64,Math.ceil(callMsPerText[role]*Math.max(1,count)*1.25+16));
      if(typeof runtime?.estimateEncodingBudget!=='function')return local;
      // 152 end: a query estimate is sized by the query text itself (fixed + per-token cost in the resident encoder).
      const hint=role==='query'&&Array.isArray(texts)?runtime.estimateEncodingBudget(role,count,texts):runtime.estimateEncodingBudget(role,count);
      if(typeof hint!=='number'||!Number.isFinite(hint)||hint<0||hint>60000)throw Error('semantic.invalid_budget_hint');
      // The resident encoder estimates inference from actual replies. A caller timeout
      // includes waiting and source checks, even when no query reached the worker.
      if(warmSendQuery && hint>0)return Math.max(64,Math.ceil(hint));
      // A text-sized query hint replaces the local per-call average: averaged over long messages, that average would
      // reserve a long query's cost for every short one (and squeeze a short send's stored-vector backfill window).
      if(role==='query' && Array.isArray(texts) && hint>0)return Math.max(64,Math.ceil(hint));
      return Math.max(local,Math.ceil(hint));
    };
    const key=(scope,model,value)=>crypto.createHash('sha256').update(JSON.stringify([scope,vectorSpaceFor(model)?['space',gemmaVectorSpace]:model,value])).digest('hex');
    const vector=value=>Array.isArray(value)&&value.length>0&&value.length<=8192&&value.every(Number.isFinite)&&value.some(n=>n!==0);
    const get=(map,k)=>{const v=map.get(k);if(v){map.delete(k);map.set(k,v);}return v;};
    function put(map,k,v,limit){const owned=v.slice();map.delete(k);map.set(k,owned);while(map.size>limit)map.delete(map.keys().next().value);return owned;}
    async function score(query,docs,{scopeId,signal,deadlineMs=1000,waitForCompletion=false,deadline:outerDeadline=Infinity,progressDeadline,identities=[],documentCacheIdentities=identities,owners=[],maxEncodeDocuments=128,purpose='search',resolveTexts,beforeEncode,prepareCachedSources,policyContext,stored,documentScopeId,sessionReference=false}={}) {
      // 152 L2: document vectors may live in a shared scope (memory headers are the same text in every session).
      // The cache key still contains the exact identity and text, so only a caller holding that text can hit it.
      // Query vectors, score evidence and the admission request stay bound to the per-request scopeId.
      const docScope=typeof documentScopeId==='string'&&documentScopeId?documentScopeId:scopeId;
      let generation=cacheGeneration;
      const empty=status=>({status,scores:docs.map(()=>null),coverage:{cached:0,total:docs.length,complete:false}});
      if(!runtime||typeof runtime.prepare!=='function'||typeof runtime.encode!=='function')return empty('unavailable');
      // Ready-worker send preflight waits across queue contention and document batches.
      // Individual encodes still use the resident worker's failure watchdog.
      const waitForSend = waitForCompletion && (purpose === 'rerank' || purpose === 'search');
      const deadline=waitForSend ? outerDeadline : Math.min(Date.now()+Math.max(1,Math.min(1000,deadlineMs)),Number.isFinite(outerDeadline)?outerDeadline:Infinity);
      // The caller may reserve a bounded window for a slow first fragment or
      // an admitted native batch. New batches still use the ordinary slice.
      let finishDeadline=Number.isFinite(progressDeadline)
        ? Math.max(deadline,Math.min(deadline+2000,progressDeadline)) : deadline;
      const descriptor=await runtime.prepare({scopeId,signal,deadline,...(waitForSend ? {budgetMs:250} : {})});
      if(beforeEncode)await beforeEncode();
      if(signal?.aborted)throw signal.reason===undefined?Error('semantic.aborted'):signal.reason;
      if(generation!==cacheGeneration)return empty('unavailable');
      // 150 号文 S18:先看 descriptor 再看期限。冷模型加载期 prepare 往往正好耗尽期限,修前先判期限就把「加载中」报成 timeout。
      if(!descriptor?.available){if(['disabled','unavailable','timeout','overloaded'].includes(descriptor?.reason))return empty(['loading','warming'].includes(descriptor.state)?'loading':descriptor.reason);throw Error('semantic.prepare_failed');}
      if(Date.now()>=finishDeadline)return empty('timeout');
      // Codec/startup readiness does not qualify a new retrieval policy. Keep
      // the explicit Gemma2 backend unavailable to consumers until its complete
      // K1/identifier/weak-evidence policy is connected across all entry points.
      if(descriptor.modelId==='embeddinggemma-2-text-q4'&&descriptor.policyReady!==true)return empty('unavailable');
      if(descriptor.modelId==='embeddinggemma-2-text-q4'&&purpose!=='rerank'&&(typeof SemanticOriginalWindows==='undefined'||!SemanticOriginalWindows.isRequest(policyContext,policyContext?.context)))return empty('unavailable');
      const minScore=descriptor.retrievalThresholds?.[purpose];
      if(purpose==='automatic'&&!(typeof minScore==='number'&&Number.isFinite(minScore)))return empty('disabled');
      const model=descriptor.modelFingerprint;if(typeof model!=='string'||!model.length||model.length>512)throw Error('semantic.invalid_model');
      let requestCodecToken=null;if(descriptor.modelId==='embeddinggemma-2-text-q4'){if(!codecProof)throw Error('semantic.untrusted_codec_result');requestCodecToken=codecProof.snapshot(model);if(requestCodecToken!==codecToken){clear();generation=cacheGeneration;codecToken=requestCodecToken;}}
      // A caller may reuse the same authorized document after an unrelated append.
      // The emitted score proof still binds identities from the current source snapshot.
      if(documentCacheIdentities!==identities && (!Array.isArray(documentCacheIdentities) ||
          documentCacheIdentities.length!==docs.length || typeof resolveTexts==='function')) {
        throw Error('semantic.invalid_document_cache_identities');
      }
      const qkey=key(scopeId,model,['query',query]),keys=docs.map((text,n)=>key(docScope,model,['document',documentCacheIdentities[n],text]));
      let q=get(queries,qkey),status='ready';const cachedDocuments=keys.map(k=>get(documents,k)||null),vectors=cachedDocuments.map(row=>row?.vector||null),encodedTexts=cachedDocuments.map(row=>row?.encodedText??null);
      // 151 阶段 4A(150 S14):调用方的持久向量(按模型指纹 + 片段来源 identity 落盘,后台编码)。读盘途中缓存被清(撤权、换模型)就当没读到。
      // 152 L4:Gemma 的分数证据要绑原文(encodedTexts)。持久层存的是原文片段的 sha256;这里经 resolveTexts(调用方的来源回读与回验)
      // 取回原文,摘要相符才把向量连同原文放进缓存行,与现场编码出的行同形。取不到、摘要不符、超期的行照常现场编码。
      if(typeof stored==='function'&&vectors.some(v=>!v)){const lookup=await stored(model);if(signal?.aborted)throw signal.reason===undefined?Error('semantic.aborted'):signal.reason;if(generation!==cacheGeneration)return empty('unavailable');
        if(typeof lookup==='function'&&descriptor.modelId!=='embeddinggemma-2-text-q4'){for(let n=0;n<vectors.length;n++)if(!vectors[n]){const v=lookup(n);if(v&&v.length>0&&v.length<=8192)vectors[n]=v;}}
        else if(typeof lookup==='function'&&typeof resolveTexts==='function'){
          const pending=[];for(let n=0;n<vectors.length;n++)if(!vectors[n]){const row=lookup(n);if(row&&typeof row.digest==='string'&&row.vector&&row.vector.length===768)pending.push([n,row]);}
          const backfillUntil=finishDeadline-(q?0:minimumBudget('query',1,false,[query])+50);
          for(let at=0;at<pending.length&&Date.now()<backfillUntil;at+=128){
            const chunk=pending.slice(at,at+128),texts=await resolveTexts(chunk.map(([n])=>n),{signal,deadline:finishDeadline});
            if(signal?.aborted)throw signal.reason===undefined?Error('semantic.aborted'):signal.reason;if(generation!==cacheGeneration)return empty('unavailable');
            if(!Array.isArray(texts)||texts.length!==chunk.length||texts.some(text=>text!==null&&typeof text!=='string'))throw Error('semantic.invalid_source');
            chunk.forEach(([n,row],i)=>{const text=texts[i];if(typeof text!=='string'||!text.length||text.length>8192||crypto.createHash('sha256').update(text).digest('hex')!==row.digest)return;
              const v=Array.from(row.vector);if(!vector(v))return;const cachedRow={vector:v,encodedText:text,owner:typeof owners[n]==='string'?owners[n]:null};
              vectors[n]=v.slice();encodedTexts[n]=text;cachedDocuments[n]=cachedRow;documents.delete(keys[n]);documents.set(keys[n],{...cachedRow,vector:v.slice()});while(documents.size>documentLimit)documents.delete(documents.keys().next().value);});
          }
        }}
      // If one measured encode exceeds the usual grace, reserve its measured
      // cost for this request. The source owner keeps time for final validation.
      const needsDocuments=cachedDocuments.some(row=>!row);
      // Automatic header admission requires complete coverage. Spending a query slot
      // on a known miss only delays prewarming and other sessions' ready queries.
      if (waitForSend && maxEncodeDocuments === 0 && needsDocuments && docScope === 'memory-headers') {
        return { ...empty('partial'), coverage:{ cached:cachedDocuments.filter(Boolean).length, total:docs.length, complete:false } };
      }
      if(finishDeadline>deadline && (!q||needsDocuments)){
        const singleCost=(q?0:minimumBudget('query',1,false,[query]))+
          (needsDocuments?sourceReserveMs+minimumBudget('document',1):0);
        finishDeadline=Math.min(progressDeadline,deadline+Math.max(2000,singleCost));
      }
      async function encode(texts,role){
        if(signal?.aborted)throw signal.reason===undefined?Error('semantic.aborted'):signal.reason;
        if(beforeEncode)await beforeEncode();
        if(signal?.aborted)throw signal.reason===undefined?Error('semantic.aborted'):signal.reason;
        if(generation!==cacheGeneration)return {ok:false,reason:'unavailable'};
        // Source resolution and the final authority guard can consume the
        // budget used to select a batch. Submit only the prefix that still fits;
        // an unchanged oversized batch must not block every later request.
        let encodedCount=texts.length;
        if(role==='document')while(encodedCount>1&&minimumBudget(role,encodedCount)>deadline-Date.now())encodedCount--;
        texts=texts.slice(0,encodedCount);
        const warmSendQuery=role==='query' && waitForSend && maxEncodeDocuments===0 && !needsDocuments && !!requestCodecToken;
        const minimumBudgetMs=minimumBudget(role,texts.length,warmSendQuery,role==='query'?texts:undefined);
        if(finishDeadline-Date.now()<minimumBudgetMs)return {ok:false,reason:'timeout'};
        const encodeOptions={role,scopeId:role==='document'?docScope:scopeId,signal,deadline:finishDeadline,minimumBudgetMs,beforeEncode,...(role==='query'?{priority:'query'}:{})};
        if(waitForSend)encodeOptions.budgetMs=8000;
        else if(finishDeadline>deadline)encodeOptions.budgetMs=finishDeadline-Date.now();
        let began=Date.now();
        let result=await runtime.encode(texts,encodeOptions);
        // A competing batch can occupy the resident worker beyond the normal
        // 200 ms retry window. Back off within the same absolute reservation.
        const extended=finishDeadline>deadline;
        for(let tries=0;result?.reason==='overloaded'&&(waitForSend||tries<(extended?24:8))&&typeof setTimeout==='function';tries++){
          // A paused runtime (soft-timeout breaker) says how long the pause lasts: wait it out only if it ends within
          // this reservation, otherwise give up now instead of polling until the send deadline.
          // A few ms of slack: a timer may fire a hair early by Date.now() and find the pause not quite over.
          const pausedMs=Number.isFinite(result.retryAfterMs)&&result.retryAfterMs>0?Math.min(60000,result.retryAfterMs)+5:0;
          const delayMs=Math.max(pausedMs,(waitForSend||extended)&&tries>=8?100:25);
          if(finishDeadline-Date.now()<=minimumBudgetMs+delayMs)break;
          await new Promise(resolve=>setTimeout(resolve,delayMs));
          if(signal?.aborted)throw signal.reason===undefined?Error('semantic.aborted'):signal.reason;
          if(beforeEncode)await beforeEncode();
          if(generation!==cacheGeneration)return {ok:false,reason:'unavailable'};
          // 4A 三审 P7:只量最后一次真正发出的那次,重试前的等待不进单条耗时估计(否则一次撞车就把预算越学越大)。
          began=Date.now();
          result=await runtime.encode(texts,encodeOptions);
        }
        if(beforeEncode)await beforeEncode();
        if(signal?.aborted)throw signal.reason===undefined?Error('semantic.aborted'):signal.reason;
        if(generation!==cacheGeneration)return {ok:false,reason:'unavailable'};
        const perText=(Date.now()-began)/Math.max(1,texts.length);
        const costCap=finishDeadline>deadline?5000:250;
        if(result?.ok)callMsPerText[role]=Math.min(costCap,Math.max(12,callMsPerText[role]*0.6+perText*0.4));
        else if(result?.reason==='timeout')callMsPerText[role]=Math.min(costCap,Math.max(callMsPerText[role]*1.5,perText));
        if(!result?.ok){if(['unavailable','disabled','timeout','overloaded'].includes(result?.reason))return result;throw Error('semantic.encode_failed');}
        const validated=descriptor.modelId==='embeddinggemma-2-text-q4'?codecProof.verify(result,{texts,role,scopeId:encodeOptions.scopeId,modelFingerprint:model}):result;
        if(validated.modelFingerprint!==model||!Array.isArray(validated.vectors)||validated.vectors.length!==texts.length||!validated.vectors.every(vector))throw Error('semantic.invalid_vectors');
        const dimension=validated.vectors[0].length;if(descriptor.modelId==='embeddinggemma-2-text-q4'&&dimension!==768)throw Error('semantic.invalid_vectors');if(validated.vectors.some(v=>v.length!==dimension)||q&&q.length!==dimension)throw Error('semantic.invalid_vectors');
        return {ok:true,modelFingerprint:validated.modelFingerprint,vectors:validated.vectors.map(v=>v.slice()),...(validated.truncated?{truncated:validated.truncated.slice()}:{}),encodedCount};
      }
      if(!q){
        const encoding=encode([query],'query');
        let result;
        if(requestCodecToken&&!needsDocuments&&prepareCachedSources){
          const [encoded,sources]=await Promise.allSettled([encoding,Promise.resolve().then(prepareCachedSources)]);
          if(signal?.aborted)throw signal.reason===undefined?Error('semantic.aborted'):signal.reason;
          if(sources.status==='rejected')throw sources.reason;
          if(encoded.status==='rejected')throw encoded.reason;
          if(generation!==cacheGeneration)return empty('unavailable');
          result=encoded.value;
        }else result=await encoding;
        if(!result.ok)return {...empty(result.reason),modelFingerprint:model};if(result.truncated?.[0])return {...empty('truncated'),modelFingerprint:model};q=put(queries,qkey,result.vectors[0],queryLimit);}
      // 维度与查询不符的持久向量(同指纹却换了维度只可能是坏件)当作没有,不进打分。
      for(let n=0;n<vectors.length;n++)if(vectors[n]&&!cachedDocuments[n]&&vectors[n].length!==q.length)vectors[n]=null;
      const missing=[];for(let n=0;n<vectors.length;n++)if(!vectors[n])missing.push(n);
      const budget=Math.max(0,Math.min(128,Math.floor(Number(maxEncodeDocuments)||0)));
      const selected=missing.slice(0,budget);
      for(let offset=0;offset<selected.length;){
        let count=Math.min(4,selected.length-offset);
        while(count>1&&minimumBudget('document',count)>deadline-Date.now())count--;
        let batch=selected.slice(offset,offset+count);
        // 151 阶段 2:剩下的预算连一片都编不完时就不再去解析下一批来源(解析要回读会话正文,修前读完才发现编不了,
        // 白白把本次 score 拖过自己的截止)。
        const admissionDeadline=offset===0?finishDeadline:deadline;
        if(Date.now()>=admissionDeadline||minimumBudget('document',1)>admissionDeadline-Date.now()){if(beforeEncode)await beforeEncode();status='timeout';break;}
        const readStarted=Date.now();
        let texts=typeof resolveTexts==='function'?await resolveTexts(batch,{signal,deadline:finishDeadline}):batch.map(n=>docs[n]);
        // A source scan may itself consume the whole reservation before any
        // encode is submitted. Keep its observed cost for the next request.
        const readMs=Date.now()-readStarted;
        if(finishDeadline>deadline&&generation===cacheGeneration&&readMs>=100)
          sourceReserveMs=Math.min(15000,Math.ceil(readMs*1.5));
        if(!Array.isArray(texts)||texts.length!==batch.length||texts.some(text=>text!==null&&typeof text!=='string'))throw Error('semantic.invalid_source');
        const usable=batch.map((n,i)=>({n,position:i,text:texts[i]})).filter(item=>typeof item.text==='string'&&item.text.length>0&&item.text.length<=8192);
        if(usable.length<batch.length)status='partial';if(!usable.length){offset+=count;continue;}
        batch=usable.map(item=>item.n);texts=usable.map(item=>item.text);const result=await encode(texts,'document');
        if(!result.ok){status=result.reason;break;}
        // Keep vectors aligned with the actual submitted source prefix. Entries
        // resolved but not executed remain pending, including gaps in usable rows.
        batch=batch.slice(0,result.encodedCount);
        batch.forEach((n,i)=>{if(result.truncated?.[i]){status='truncated';return;}vectors[n]=result.vectors[i];encodedTexts[n]=texts[i];documents.delete(keys[n]);documents.set(keys[n],{vector:vectors[n].slice(),encodedText:encodedTexts[n],owner:typeof owners[n]==='string'?owners[n]:null});while(documents.size>documentLimit)documents.delete(documents.keys().next().value);});
        offset+=usable[result.encodedCount-1].position+1;
        if(Date.now()>=deadline){status='timeout';break;}
      }
      if(generation!==cacheGeneration)return empty('unavailable');
      // A genuine worker timeout can close the transport before this slice returns.
      // Discard the slice if that transport can no longer attest its scores.
      if(requestCodecToken && status==='timeout' && runtime.descriptor?.()?.available===false)return empty('timeout');
      if(requestCodecToken&&codecProof.snapshot(model)!==requestCodecToken)return empty('unavailable');
      const norm=v=>Math.sqrt(v.reduce((sum,n)=>sum+n*n,0)),qn=norm(q);
      const scores=vectors.map(v=>{if(!v)return null;if(v.length!==q.length)throw Error('semantic.invalid_vectors');return v.reduce((sum,n,i)=>sum+n*q[i],0)/(norm(v)*qn);});
      const cached=vectors.filter(Boolean).length,complete=cached===docs.length;
      if(status==='ready'&&!complete)status='partial';
      // The last successful batch may finish on the slice boundary. No missing scores remain.
      if(status==='timeout'&&complete)status='ready';
      const effectiveMinimum=typeof minScore==='number'&&Number.isFinite(minScore)?minScore:0.85;
      const admission=purpose==='search'&&descriptor.modelId===searchPolicy.modelId && Number.isFinite(descriptor.retrievalThresholds?.search)?assessAdmission(query,docs,scores,{complete,minScore:effectiveMinimum}):null;
      const scored={status,scores,modelFingerprint:model,minScore:admission?admission.features.minimumCosine:effectiveMinimum,coverage:{cached,total:docs.length,complete,encoded:cached-(docs.length-missing.length)},...(admission?{admission}:{})};
      if(descriptor.modelId==='embeddinggemma-2-text-q4')sealScoreEvidence(scored,{query,scopeId,modelFingerprint:model,docs,identities,queryVector:q,vectors,encodedTexts,referenceMean:sessionReference?sessionReferenceMean(q,qn):undefined,stillCurrent:()=>generation===cacheGeneration&&codecProof.snapshot(model)===requestCodecToken});
      return scored;
    }
    // 152 L2: encode documents ahead of any query, into the same cache rows score() reads. Nothing is scored or
    // disclosed here; resolveTexts/beforeEncode keep the caller's source checks before every bounded batch.
    // Background callers do not queue behind foreground work (maxWaitMs:0) and come back later on 'busy'.
    async function prime(docs,{documentScopeId,identities=[],owners=[],signal,deadline=Infinity,maxEncodeDocuments=512,resolveTexts,beforeEncode,priority='background',maxWaitMs=0,gapMs=0,batchSize=1}={}){
      let generation=cacheGeneration;
      const aborted=()=>{if(signal?.aborted)throw signal.reason===undefined?Error('semantic.aborted'):signal.reason;};
      const out=(status,extra={})=>({status,total:Array.isArray(docs)?docs.length:0,cached:0,encoded:0,...extra});
      if(!runtime||typeof runtime.prepare!=='function'||typeof runtime.encode!=='function')return out('unavailable');
      if(typeof documentScopeId!=='string'||!documentScopeId||!Array.isArray(docs)||docs.length>documentLimit||docs.some(text=>typeof text!=='string'))throw Error('semantic.prime_invalid');
      // A one-millisecond join: a cold runtime starts loading and this pass reports loading instead of waiting.
      const descriptor=await runtime.prepare({scopeId:documentScopeId,signal,deadline:Math.min(deadline,Date.now()+250),budgetMs:1});
      aborted();if(generation!==cacheGeneration)return out('unavailable');
      if(!descriptor?.available)return out(['loading','warming'].includes(descriptor?.state)?'loading':String(descriptor?.reason||'unavailable'));
      if(descriptor.modelId==='embeddinggemma-2-text-q4'&&descriptor.policyReady!==true)return out('unavailable');
      const model=descriptor.modelFingerprint;if(typeof model!=='string'||!model.length||model.length>512)throw Error('semantic.invalid_model');
      const gemma=descriptor.modelId==='embeddinggemma-2-text-q4';let token=null;
      if(gemma){if(!codecProof)throw Error('semantic.untrusted_codec_result');token=codecProof.snapshot(model);if(token!==codecToken){clear();generation=cacheGeneration;codecToken=token;}}
      const keys=docs.map((text,n)=>key(documentScopeId,model,['document',identities[n],text]));
      const missing=[];for(let n=0;n<keys.length;n++)if(!documents.has(keys[n]))missing.push(n);
      let status='ready',encoded=0;
      const pending=missing.slice(0,Math.max(0,Math.min(documentLimit,Math.floor(Number(maxEncodeDocuments)||0))));
      for(let at=0;at<pending.length;){
        // Keep a background lease short enough for foreground queries to interleave.
        let count=Math.min(pending.length-at,4,Math.max(1,Math.floor(Number(batchSize)||1)));
        while(count>1&&!(runtime.estimateEncodingBudget?.('document',count)<=150))count--;
        const batch=pending.slice(at,at+count);at+=count;
        if(encoded && gapMs>0)await new Promise(resolve=>setTimeout(resolve,gapMs));
        aborted();if(Date.now()>=deadline){status='timeout';break;}
        const texts=typeof resolveTexts==='function'?await resolveTexts(batch):batch.map(n=>docs[n]);aborted();
        if(!Array.isArray(texts)||texts.length!==count||texts.some(text=>text!==null&&typeof text!=='string'))throw Error('semantic.invalid_source');
        if(generation!==cacheGeneration)return out('unavailable');
        if(texts.some(text=>!text||text.length>8192)){status='partial';continue;}
        const result=await runtime.encode(texts,{role:'document',scopeId:documentScopeId,signal,priority,maxWaitMs,deadline:Math.min(deadline,Date.now()+2000),budgetMs:2000,beforeEncode});
        aborted();if(generation!==cacheGeneration)return out('unavailable');
        if(!result?.ok){if(['unavailable','disabled','timeout','overloaded'].includes(result?.reason)){status=result.reason==='overloaded'?'busy':result.reason;break;}throw Error('semantic.encode_failed');}
        const validated=gemma?codecProof.verify(result,{texts,role:'document',scopeId:documentScopeId,modelFingerprint:model}):result;
        if(validated.modelFingerprint!==model||!Array.isArray(validated.vectors)||validated.vectors.length!==count||
           validated.vectors.some(v=>!vector(v)||gemma&&v.length!==768))throw Error('semantic.invalid_vectors');
        for(let i=0;i<count;i++){
          const n=batch[i];
          if(validated.truncated?.[i]){status='truncated';continue;}
          documents.delete(keys[n]);documents.set(keys[n],{vector:validated.vectors[i].slice(),encodedText:texts[i],owner:typeof owners[n]==='string'?owners[n]:null});
          while(documents.size>documentLimit)documents.delete(documents.keys().next().value);
          encoded++;
        }
      }
      if(generation!==cacheGeneration)return out('unavailable');
      if(token){let current=null;try{current=codecProof.snapshot(model);}catch{current=null;}if(current!==token)return out('unavailable');}
      const cached=keys.reduce((count,k)=>count+(documents.has(k)?1:0),0);
      return out(status==='ready'&&cached<keys.length?'partial':status,{cached,encoded,modelFingerprint:model});
    }
    return Object.freeze({score,prime,clear,forget});
  }
// Only the automatic memory adapter can issue a synchronous resolver, bracketed by
// two complete owner checks. All other consumers verify each asynchronous read.
const checkedMemoryResolvers = new WeakSet();
const SemanticWindowPolicy = (() => {
// Unregistered research policy. Raw coarse rank is global to one complete
// producer search, while every scalar verdict remains bound to its own field.
const crypto=require('node:crypto'),Windowing=typeof SemanticOriginalWindows==='undefined'?null:SemanticOriginalWindows;
const hash = value => crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
const CONTRACT = Object.freeze({ id: 'embeddinggemma2-global-eligible-k1-cos070-window-v1',modelId:'embeddinggemma-2-text-q4',modelFingerprint:'sha256:1e27f73137a2b2a0b92582d1755352952bcd296da4648d6c99017ca110d56e73', topK: 1, threshold: .70, scoreKind:'cosine-not-probability', verifier:null,
  weakWindow: 'fixed-best-eligible-original96-overlap16-before-cosine-admission; no-result-driven-window-switch', metadataDisplay: 'same-field-complete-projected-context-not-raw-window-quote', coarseThreshold: null, strong: 'same-original-field-only', unknown: 'not-promoted-and-partial', pools:Object.freeze({session:'complete eligible committed-body pool plus same-field lexically related metadata including strong fields; no unrelated metadata discovery',memory:'complete bounded eligible memory-header fields',observation:'complete bounded registered-tool or authorized-projected-message fields'}),geometry:Object.freeze({message:'canonical-message-v3 original96/16',memory:'raw-original-v1 original96/16',metadata:'raw-metadata-v1 original96/16',committedMessage:'privacy-projected-v1 placeholder-safe96/16'}),metadataContext:'identity title/brief.title/cwd are labels; summary/gist need their own admitted field; recent request omitted without a field proof',automatic: null });

const normalize = text => text.normalize('NFKC').toLowerCase();
function codes(text) {
  return (text.match(/[a-z0-9]+(?:[-_][a-z0-9]+)+/g) || []).filter(token => /[a-z]/.test(token) && /\d/.test(token));
}
const value = '(?<![a-z0-9_-])(?:\\d+(?:[.,]\\d+)?|[零〇一二两三四五六七八九十百千万]+|\\b(?:zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred)\\b)';
// A duration can be written without a numeral. Keep articles out of counts,
// prices and IDs, and distinguish a repeating interval from elapsed time.
const implicitDuration = /半(?:天|年|个月|小时|分钟|秒)|\ban? (?:second|minute|hour|day|week|month|year)\b/iu;
const languageNames = {english:'英语|英文',chinese:'中文|汉语',german:'德语|德文',french:'法语|法文',spanish:'西班牙语',
  italian:'意大利语',japanese:'日语|日文',korean:'韩语|韩文',russian:'俄语|俄文',portuguese:'葡萄牙语',arabic:'阿拉伯语'};
const numberTypes = [
  [/多少钱|价格|费用|\bhow much (?:is|was|are|were) (?:the|a|an|my|our|breakfast|lunch|dinner|parking|admission|delivery|shipping|rent|tuition)\b|how much.*(?:cost|pay|paid|charge|spend|spent|sell|buy|rent|rental|admission|ticket|fare|fee)\b|\b(?:price|cost)\b/, /元|美元|英镑|欧元|dollars?|euros?|pounds?/],
  [/小时|hours?\b/, /个?小时|hours?\b/], [/分钟|minutes?\b/, /分钟|minutes?\b/],
  [/毫秒|milliseconds?\b/, /毫秒|milliseconds?\b/], [/秒钟|几秒|多少秒|\bseconds?\b/, /秒钟?|\bseconds?\b/],
  [/几天|多少天|\bdays?\b/, /天|日|(?:个)?工作日|(?:(?:business|working)\s+)?days?\b/], [/多少行|几行|\brows?\b|\blines?\b/, /行|rows?\b|lines?\b/],
  [/几周|多少周|\bweeks?\b/, /周|星期|weeks?\b/], [/几个月|多少个月|\bmonths?\b/, /个月|months?\b/],
  [/几年|多少年|\byears?\b/, /年|years?\b/],
  [/字数|字符|长度|\blength\b|\bcharacters?\b/, /字节|字符|个字|bytes?|characters?|cm\b|mm\b|厘米|毫米/],
];
const count = new RegExp(value + '\\s*(?:个|位|张|份|件|人|名|台|条|把|本|组|次|项|种|套|只|顶|双|床|瓶|页|扇|天|周|年|分钟?|小时|秒|米|(?:摄氏|华氏)?度|(?!is\\b|are\\b|was\\b|were\\b|of\\b|the\\b|and\\b)[a-z]{2,}\\b)', 'i');
const attrs = [
  [/品牌|牌子|\bbrand\b/, /(?:品牌|牌子|\bbrand)\s*(?:名|为|是|叫|is|name|[:=])?\s*[^\s:：=。，,;；]{2,}/],
  [/厂家|制造商|生产商|\bmanufactur(?:er|ed)\b/, /(?:制造商|生产商|厂家)\s*(?:是|为|[:=])\s*\S+|由.{2,24}(?:制造|生产)|(?:made|manufactured|produced) by\s+[\w\p{L}]+|manufacturer\s*[:=]\s*\S+/u],
  [/作者|编写者|\bauthor\b|\bwho (?:wrote|drew|composed)/, /(?:作者|编写者)\s*(?:是|为|[:=])\s*\S+|由[\p{Script=Han}]{1,12}(?:编写|执笔|作曲|绘制)|\b[a-z]+ (?:wrote|drew|composed)\b|(?:written|drawn|composed) by\s+\w+|author\s*[:=]\s*\S+/u],
  [/叫什么名字|姓名|\bwhat is the name\b/, /(?:姓名|名字)\s*(?:叫|是|为|[:=])\s*\S+|名叫\S+|\b(?:named|called)\s+\w+|\bname\s*[:=]\s*\S+/],
];

// A semantic neighbor may describe the right subject but omit the requested
// fact. For automatic additions require an observable value for explicit,
// recognizable questions. Use only fields that can be seen in the outgoing
// index. Ordinary requests and unrecognized questions keep their vector policy.
const automaticMemoryEvidence = (() => {
  const scalar = '(?:' + value + '|\\b(?:half|quarter)\\b|半)';
  const quantity = units => new RegExp(scalar + '\\s*(?:' + units + ')(?![a-z])', 'iu');
  const currency = new RegExp('[$€£¥￥]\\s*' + scalar, 'iu');
  const money = quantity('元|块(?:钱)?|美元|美金|人民币|英镑|欧元|日元|[美欧]分|dollars?|cents?|euros?|pounds?|yuan|yen|rmb|usd|eur|gbp');
  const duration = quantity('天|周|星期|个月|年|个?小时|个?钟头|分钟?|秒钟?|(?:个)?工作日|(?:(?:business|working)\\s+)?days?|weeks?|months?|years?|hours?|minutes?|seconds?|milliseconds?');
  const distance = quantity('毫米|厘米|公分|公里|千米|米|英寸|英尺|mm|cm|km|m|met(?:er|re)s?|inch(?:es)?|feet|foot|miles?');
  const year = /(?:\b(?:1\d{3}|2\d{3})\b|[一二〇零][〇零一二三四五六七八九]{3}年|去年|前年|今年|明年|\b(?:last|this|next) year\b)/iu;
  const month = /(?:[一二三四五六七八九十\d]{1,3}月|上个?月|下个?月|本月|\b(?:january|february|march|april|june|july|august|september|october|november|december|(?:in|last|this|next) may|may \d{1,2}|(?:last|this|next) month)\b)/iu;
  const clock = /(?:\b\d{1,2}[:：]\d{2}\b|\b\d{1,2}\s*(?:a\.?m\.?|p\.?m\.?|o'clock)\b|[零一二两三四五六七八九十\d]+[点時时](?!间)|清晨|黎明|中午|午夜|\b(?:noon|midnight|dawn|dusk)\b)/iu;
  const weekday = /(?:星期|周|礼拜)[一二三四五六日天]|\b(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday)s?\b/iu;
  const monthNames = '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
  const dayNumber = '(?:[12]\\d|3[01]|0?[1-9])(?:st|nd|rd|th)?';
  const day = new RegExp('[一二三四五六七八九十]{1,2}月(?:初|廿|[一二三四五六七八九十])[一二三四五六七八九十]{0,2}|[一二三四五六七八九十\\d]{1,3}(?:日|号)|昨天|今天|明天|\\b(?:yesterday|today|tomorrow)\\b|\\b\\d{1,2}[-/]\\d{1,2}\\b|\\b' +
    monthNames + '\\s+' + dayNumber + '\\b|\\b' + dayNumber + '\\s+(?:of )?' + monthNames + '\\b', 'iu');
  const abbreviatedDate = new RegExp('\\b(' + monthNames + ')\\.(?=\\s+' + dayNumber + '\\b)', 'giu');
  const period = '(?:hours?|days?|nights?|weeks?|months?|years?|miles?|kilomet(?:er|re)s?|cycles?|uses?)';
  const frequency = new RegExp('\\b(?:daily|weekly|monthly|quarterly|yearly|annually|nightly|hourly)\\b|\\b(?:every|each) (?:other |' + scalar + ' )?' + period +
    '\\b|\\bevery (?:monday|tuesday|wednesday|thursday|friday|saturday|sunday)\\b|\\b(?:once|twice|' + scalar + ' times?) (?:a|per|each) ' + period + '\\b|每(?:个(?:月|星期|小时|季度)|[天日周月年晚夜旬季])|每(?:隔|跑|运行|行驶)?' + scalar +
    '\\s*(?:天|周|个?月|年|分钟|个?小时|公里|里程|次)|隔(?:天|日|周|月|年)|[一二两三四五六七八九十\\d]+(?:天|周|月|年)[一二两三四五六七八九十\\d]+次', 'iu');
  const askFrequency = /(?:多(?:长时间|久).{0,8}一(?:次|回)|多频繁|\bhow (?:often|frequently)\b)/iu;
  const elapsed = {test(sentence) {
    const rest = sentence.replace(/(?:每(?:隔)?|间隔)[零〇一二两三四五六七八九十百千万\d]+个?(?:小时|分钟|周|月|年|天)|\bevery (?:other |[\w-]+ )?(?:seconds?|minutes?|hours?|days?|weeks?|months?|years?)\b/giu, '');
    return duration.test(rest) || implicitDuration.test(rest);
  }};
  const colors = /[红橙黄绿青蓝紫粉黑白灰褐棕银金]色|深[红绿蓝紫]|浅[红绿蓝紫]|朱红|藏青|米白|象牙白|\b(?:red|orange|yellow|green|blue|purple|pink|black|white|gr[ae]y|brown|beige|silver|gold|amber|teal|violet|crimson|navy|ivory|indigo|maroon|turquoise)\b/iu;
  const concreteModel = /(?<![a-z0-9])(?=[a-z0-9-]*[a-z])(?=[a-z0-9-]*\d)[a-z0-9]+(?:[-_][a-z0-9]+)*(?![a-z0-9])/iu;
  const missing = /未知|不详|不明|(?:未|没有)(?:记录|确定|提供|注明|填写|标明|写明)|尚无|待定|待确认|\b(?:unknown|unspecified|unrecorded|undetermined|undecided|(?:not|never) (?:yet )?(?:known|recorded|specified|available|confirmed|named|identified|listed|given|written|documented))\b/iu;
  // A role label on an empty form is not an identified actor. In English
  // accept a named/first-person subject, a passive by-phrase or an assignment.
  function actor(role, active, passive, zhRole, zhAction) {
    const subject = "(?:\\b(?:I|We|we|i)|\\b(?!(?:Who|Whom|Whose|What|Which|When|Where|Why|How|Someone|Somebody)\\b)\\p{Lu}[\\p{L}'’-]+)";
    const name = "(?:\\p{Lu}[\\p{L}'’-]+|me\\b|us\\b)";
    const assigned = new RegExp(subject + '\\s+(?:personally\\s+)?(?:' + active + ')\\b|\\b(?:' + passive + ')\\s+by\\s+' + name +
      '|\\b(?:' + role + ')\\s*(?:is|was|[:=])\\s*' + name +
      '|(?:由|请)[\\p{Script=Han}]{1,12}(?:负责)?(?:' + zhAction + ')|(?:' + zhRole + ')(?:是|为|叫|[:：])\\s*[\\p{L}]+', 'u');
    const unassigned = /\b(?:no|none|nobody|no-one|not|never|unassigned|anonymous|blank|empty)\b|n['’]t\b|无人|没有|未填|留白|空白|不是|并非/iu;
    return {test: clause => !unassigned.test(clause) && assigned.test(clause)};
  }
  // A dimension needs a value bound to its label. A nearby 6 mm screw
  // cannot establish a cover's thickness. A dimension-labelled title can
  // also bind a description consisting of just the value.
  function askedDimension(zhAsk, englishNoun, englishHow) {
    const nounQuestion = "\\b(?:what|which)(?:['’]s| is| was)? (?:the |its |our |my )?(?:[a-z][a-z0-9 -]{0,40}['’]s )?" + englishNoun + '\\b';
    return new RegExp(zhAsk + '|' + nounQuestion + (englishHow ? '|\\bhow ' + englishHow + '\\b' : ''), 'iu');
  }
  const dimensions = [
    [askedDimension('多厚|(?:厚度|厚薄).{0,5}(?:多少|几何)|(?:几|多少).{0,4}厚', 'thickness', 'thick'), /厚度?|\b(?:thick|thickness)\b/iu],
    [askedDimension('多宽|宽度.{0,5}(?:多少|几何)', 'width', 'wide'), /宽度?|\b(?:wide|width)\b/iu],
    [askedDimension('多高|高度.{0,5}(?:多少|几何)', 'height', 'tall'), /高度?|\b(?:tall|high|height|altitude)\b/iu],
    [askedDimension('多深|深度.{0,5}(?:多少|几何)', 'depth', 'deep'), /深度?|\b(?:deep|depth)\b/iu],
    [askedDimension('直径.{0,5}(?:多少|几何|几)', 'diameter'), /直径|\bdiameter\b/iu],
    [askedDimension('半径.{0,5}(?:多少|几何|几)', 'radius'), /半径|\bradius\b/iu],
  ];
  const bareDistance = new RegExp('^\\s*(?:about|approximately|约|大约)?\\s*' + distance.source + '[.。;；\\s]*$', 'iu');
  function dimensionEvidence(label) {
    const named = '(?:' + label.source + ')';
    const bound = new RegExp(named + '\\s*(?:(?:约?为|是|约|达|有|[:=]|was|is|of|measures?|measured)\\s*)?(?:(?:about|approximately|大约)\\s*)?' + distance.source +
      '|' + distance.source + '\\s*(?:(?:in|of)\\s+)?' + named, 'iu');
    return {test: (clause, title) => bound.test(clause) || (label.test(title) && bareDistance.test(clause))};
  }
  const asksLength = askedDimension('长度.{0,5}(?:多少|几)|多长(?!时间)', 'length');
  const physicalLength = dimensionEvidence(/长度?|\b(?:long|length)\b/iu);
  const textLength = quantity('个?字符|个字|位|字节|characters?|letters?|digits?|bytes?');
  const asksCapacity = askedDimension('容量(?:为|是)?多少', 'capacity');
  const volume = quantity('毫升|公升|升|ml|l|lit(?:er|re)s?|millilit(?:er|re)s?|gallons?|fl\\.? oz');
  const chargeCapacity = quantity('毫安时|安时|mah|ah');
  const storageCapacity = quantity('吉字节|字节|tb|gb|mb|bytes?|megabytes?|gigabytes?|terabytes?');
  const seats = new RegExp('(?:容纳|可坐|能坐)' + scalar + '[位人名]|\\b(?:seats?|holds?)\\s+' + scalar + '\\s+(?:people|guests|persons?)\\b|' + scalar + ' seats?\\b', 'iu');
  // Require an attribution of the requested action. Seeing a person in a
  // semantically close note does not establish that they gave or repaired it.
  const familyOrRole = '(?:[爸妈叔伯舅姨姑哥姐弟妹爷奶]|父亲|母亲|师傅|同事|邻居|店主|店员|管理员|志愿者|技师|工匠|裁缝|锁匠|承包商|供应商|公司|小组|团队)';
  function attributedAction(english, chinese) {
    const named = "(?:(?!(?:Who|What|Someone|Somebody|Nobody|Anyone|Everybody|Nothing|Something)\\b)[A-Z][\\p{L}'’-]*|[Ww]e|[Mm]y (?:friend|sister|brother|mother|father|aunt|uncle|cousin|daughter|son|colleague)|[Tt]he (?:technician|engineer|mechanic|electrician|carpenter|owner|tailor|supplier|driver|team))";
    const assignment = new RegExp('\\b' + named + '\\s+(?:personally )?(?:' + english + ')\\b|\\b(?:' + english + ')\\s+by\\s+' + named +
      '|(?:由|找|请|是)(?:(?![谁给被把在从])[\\p{Script=Han}]){1,10}(?:' + chinese + ')|' + familyOrRole + '(?:亲自|亲手|来|曾|帮忙)?(?:' + chinese + ')|[\\p{Script=Han}]{2,4}(?:亲手|亲自)(?:' + chinese + ')', 'u');
    return {test: clause => !/(?:不是|并非|没人|无人|未曾|不知)|\b(?:not|nobody|never|who|no one)\b|n['’]t\b/iu.test(clause) && assignment.test(clause)};
  }
  const purchaseSource = /(?:买自|购自|订自|采购自|从.{1,18}(?:买|购|订)|在.{1,18}(?:买|购|订)|.{1,16}(?:店|铺|厂|行|市场)(?:买|购|订)|\b(?:bought|ordered|purchased|sourced|got)\b[^.;!?]{0,40}?\b(?:at|from)\s+(?:the\s+|a\s+)?[\p{L}\d]+|\b(?:supplier|vendor|retailer)\s*(?:is|was|[:=])\s*\w+)/iu;
  const namedVariety = /(?:品种|种类)(?:名)?\s*(?:为|是|叫|[:：])\s*\S+|\b(?:[Cc]ultivar|[Vv]ariety|[Bb]reed)(?: name)?\s*(?:is|was|[:=]|called|named)\s*[\p{L}\d]+|\b(?:cv\.\s*|[Cc]ultivar\s+)[“"'‘]?[A-Z][\p{L}'’-]+/u;
  const namedTypeface = /(?:字体|字型)(?:名)?\s*(?:为|是|叫|[:：])\s*\S+|(?:用|采用|选用).{1,12}(?:体|字体)|\b(?:[Ff]ont|[Tt]ypeface)(?: name)?\s*(?:is|was|[:=]|called|named)\s*\w+|\b(?:[Ss]et|[Tt]ypeset|[Pp]rinted) in [\p{Lu}][\p{L}-]+/u;
  const material = '(?:wood(?:en)?|cork|felt|steel|copper|brass|iron|alumin(?:u|iu)m|cotton|nylon|wool(?:len)?|linen|silk|polyester|leather|glass|porcelain|ceramic|plastic|rubber|silicone|cardboard|paper|bamboo|木材|木头|软木|毛毡|钢材|不锈钢|黄铜|铝合金|棉布|羊毛|亚麻|丝绸|尼龙|涤纶|皮革|玻璃|陶瓷|塑料|橡胶|硅胶|纸板|竹子)';
  const materialEvidence = new RegExp('\\b(?:is|was|(?:sheet|piece|strip|square|layer) of|material\\s*[:=])\\s+' + material + '\\b|(?:由|用)?' + material + '(?:制成|制作|打造)|(?:材质|材料)(?:为|是|[:：])\\s*\\S+|\\bmade (?:of|from) (?!an?\\b|the\\b|several\\b|something\\b|unknown\\b)[a-z]{2,}', 'iu');
  const collateral = /(?:抵押物|担保物)(?:是|为|[:：])\s*\S+|(?:押|暂扣|暂收|寄存).{0,12}(?:证件|身份证|学生证|代币|凭证)|\b(?:token|voucher|badge|card|passport|key)\b.{0,34}\b(?:returned|refunded|comes back|as (?:security|collateral))\b/iu;
  const moneyValue = '(?:' + currency.source + '|' + money.source + ')';
  const depositAmount = new RegExp('(?:押金|定金|保证金|\\bdeposit\\b)\\s*(?:(?:is|was|of|amounts? to|costs?|为|是|约|[:=])\\s*)?' + moneyValue + '|' + moneyValue +
    '\\s*(?:的|refundable )?(?:押金|定金|保证金|deposit\\b)|不(?:收|用交)押金|免押金|\\bno deposit\\b', 'iu');
  const countedWord = new Intl.Segmenter('zh', {granularity:'word'});
  const chineseNumerals = '零〇一二两三四五六七八九十百千万';
  // A classifier is useful evidence across scripts, but a duration, price
  // or percentage must never stand in for an object count. Within the same
  // script keep the more specific noun binding below.
  const objectsZh = quantity('个(?!月|工作日)|张|份|本|件|只|台|条|组|杯|把|套|辆|棵|枚|箱|块(?!钱)|支|座|间|颗|项|种|顶|双|床|瓶|页|扇');
  const objectsEn = quantity('[- ](?!seconds?\\b|minutes?\\b|hours?\\b|(?:business |working )?days?\\b|weeks?\\b|months?\\b|years?\\b|times?\\b|percent\\b|dollars?\\b|euros?\\b|pounds?\\b|degrees?\\b|kilograms?\\b|(?:milli)?lit(?:er|re)s?\\b)(?:[a-z]+ ){0,2}[a-z]+s\\b');
  const people = quantity('个?人|位|名|people|persons?|reviewers?|workers?|students?|employees?|members?|participants?|staff|guests?|children|adults?');
  function countEvidence(question) {
    const en = /\bhow many\s+([a-z][a-z -]{0,64})/u.exec(question);
    const zh = /(?:多少|几)([个张份本件只台条组名位人杯把套辆棵枚箱支座间颗项种顶双床瓶页扇]\p{Script=Han}{0,16})/u.exec(question);
    if (!en && !zh) return null;
    // "How many people review the form?" has no auxiliary before the verb.
    // Prefer the first plural head in that case over a later object.
    const englishWords = en?.[1].split(/\s+(?:and|or|of|in|on|for|with|did|do|does|is|are|were|was|can|could|have|has|had|must|should|will|would)\b/u)[0].trim().split(/\s+/u);
    const phrase = englishWords ? englishWords.find(word => /^(?:people|children|men|women)$|[^su]s$/u.test(word)) || englishWords.at(-1) : zh[1];
    if (/^(?:seconds?|minutes?|hours?|days?|weeks?|months?|years?|watts?|degrees?|hertz|khz|gallons?|(?:milli)?lit(?:er|re)s?)$/u.test(phrase)) return null;
    // These two classifier families have useful cross-script forms even where
    // a noun is omitted ("it requires two people" / "需要两位").
    if (/^(?:(?:个)?(?:人|空格)|名|位)|^(?:people|persons?|reviewers?|spaces?)$/u.test(phrase)) {
      return /空格|spaces?/u.test(phrase) ? quantity('[- ]?spaces?|空格') : people;
    }
    if (/^个(?:月|工作日)/u.test(phrase)) return null;
    // Counts of containers and counts of their contents are not interchangeable.
    // Across scripts, a capacity statement can only establish a count of the
    // container itself if the number actually modifies the container noun.
    const containers = [
      [/纸盒|托盘/u, 'trays?'], [/箱子|盒子|箱体/u, 'box(?:es)?'], [/货架|架子/u, 'shel(?:f|ves)'],
      [/抽屉/u, 'drawers?'], [/机柜|柜子/u, 'cabinets?'], [/房间|教室/u, '(?:class)?rooms?'],
    ];
    // ICU may split a known compound into single characters. Resolve a
    // leading compound before taking the first segmented word.
    const object = phrase.slice(1);
    const container = zh && containers.find(([label]) => object.search(label) === 0);
    const head = en ? phrase.replace(/s$/u, '') : container ? object.match(container[0])[0]
      : Array.from(countedWord.segment(object))[0]?.segment;
    if (!head || !/^[a-z-]+$|^\p{Script=Han}+$/u.test(head)) return zh ? {test: text => objectsZh.test(text) || objectsEn.test(text)} : null;
    const noun = en ? '\\b' + head + 's?\\b' : head;
    // Bind a compound noun through its actual modifiers, never through
    // arbitrary intervening words ("three drawers containing tickets").
    const prefix = englishWords?.slice(0,englishWords.indexOf(phrase)).filter(Boolean) || [];
    const modifier = prefix.length ? '(?:' + prefix.join('\\s+') + '\\s+)?' : '';
    const classifier = en ? '[-\\s]*' + modifier : '\\s*' + phrase[0] + '?';
    const literal = new RegExp(scalar + classifier + noun + '|' + noun +
      '\\s*(?:(?:count|total|quantity)\\s*(?:is|was|[:=])|(?:数量|总数|共有|共计)\\s*[为是:：]?)\\s*(?:' + scalar + '|[' + chineseNumerals + ']+)', 'iu');
    const translated = en && /^(?:book|volume|magazine|notebook)$/u.test(head) ? quantity('本|册|卷') : objectsZh;
    const englishCount = container ? quantity('(?:[a-z]+ ){0,2}' + container[1]) : objectsEn;
    return {test: text => literal.test(text) || (en ? translated.test(text) : !/\p{Script=Han}/u.test(text) && englishCount.test(text))};
  }
  const attributes = [
    ...dimensions.map(([ask, label]) => [ask, [dimensionEvidence(label)]]),
    [/\b(?:which|what)\b[^?!.]{0,64}\bdeposit\b|用什么(?:作|做|当)押金/iu, [depositAmount, collateral]],
    [/(?<![提列举说给讲写])几点|什么时刻|\bwhat time\b|\bat what hour\b/iu, [clock]],
    [/\bhow (?:early|late)\b/iu, [clock, duration]],
    [/(?:哪一?年|几几年|\b(?:what|which) year\b)/iu, [year]],
    [/(?:哪一?个?月|几月份?|\b(?:what|which) month\b)/iu, [month]],
    [/(?:哪一?天|几号|什么日期|\b(?:what|which) (?:day|date)\b)/iu, [weekday, day]],
    [/星期几|周几|\bday of the week\b/iu, [weekday]],
    [/(?:多重|多少(?:克|公斤|千克|斤)|什么克重|\bhow heavy\b|\b(?:what|how much)\b.*\bweigh(?:s|ed|t)?\b)/iu, [quantity('公斤|千克|毫克|克|斤|吨|mg|g|kg|grams?|kilograms?|pounds?|lbs?|ounces?|oz|tons?')]],
    [/(?:多少瓦|几瓦|\b(?:what wattage|how many watts)\b)/iu, [quantity('瓦(?:特)?|千瓦|w|kw|watts?|kilowatts?')]],
    [/(?:多少|几)(?:毫米|厘米|公分|公里|千米|英寸|英尺|米)|多远|\bhow far\b/iu, [distance]],
    [askedDimension('(?:多少|几)(?:升|毫升)|\\bhow many (?:litres?|liters?|millilitres?|milliliters?|gallons?)\\b', 'volume'), [volume]],
    [askedDimension('多少(?:摄氏|华氏)?度|温度.{0,3}多少|\\bhow many degrees\\b', 'temperature', '(?:hot|cold)'), [quantity('°\\s*[cf]?|摄氏度|华氏度|度|degrees?(?: celsius| fahrenheit)?|celsius|fahrenheit')]],
    [/(?:多少码|几码|尺码.{0,4}(?:多少|什么)|\b(?:what|which)(?: shoe| clothing)? size\b)/iu, [distance, quantity('码|号'), /(?:\bsize\s*[:=]?\s*(?:\d+(?:\.\d+)?\b|[xsml]{1,4}\b|small\b|medium\b|large\b)|[大中小]号|[XSML]{1,4}码)/iu]],
    [/(?:多少赫兹|采样率.{0,6}(?:多少|什么)|什么采样率|\b(?:what (?:sampling|sample) rate|how many (?:hertz|khz))\b)/iu, [quantity('赫兹|千赫(?:兹)?|hz|khz|hertz|kilohertz')]],
    [/(?:什么颜色|哪(?:个|种)?颜色|颜色(?:是|为)?(?:什么|哪)|是什么色|\b(?:what|which)(?:['’]s| (?:is|was))?(?: the| its)? colou?r\b)/iu, [colors]],
    [/(?:什么型号|哪(?:个|一)?(?:型号|款)|型号(?:是什么|是哪个)|\b(?:what|which)(?:['’]s| (?:is|was))?(?: the| its)? model\b)/iu, [concreteModel, /(?:型号(?:为|是|[:：])|model\s*[:=])\s*[\p{L}\p{N}]+/iu]],
    [/(?:什么(?:牌子|品牌)|哪(?:个|一)?(?:品牌|牌子)|品牌(?:是|叫)|\b(?:what|which|whose)(?:['’]s| (?:is|was))?(?: the| its)? brand\b(?!-))/iu, [/(?:品牌|牌子)(?:名)?(?:为|是|叫|[:：])\s*\S+|\bbrand(?: name)?\s*(?:is|was|[:=])\s*\w+/iu]],
    [/(?:哪(?:家|个)(?:厂家|制造商)|谁(?:生产|制造)|\b(?:who (?:made|manufactured)|(?:which|what) manufacturer)\b)/iu, [actor('[Mm]aker|[Mm]anufacturer','made|manufactured|built','made|manufactured|built','制造商|厂家','制作|制造|生产')]],
    [/(?:作者是(?:谁|哪)|谁(?:写|编写|画|作曲)|\bwho (?:wrote|drew|composed)\b)/iu, [actor('[Aa]uthor|[Ww]riter|[Cc]omposer|[Ii]llustrator','wrote|drew|composed','written|drawn|composed','作者|作曲者|编写者','编写|执笔|作曲|绘制')]],
    [/(?:谁.{0,6}(?:捐|赠)|捐赠者是(?:谁|哪)|\b(?:who (?:donated|contributed)|who was the donor)\b)/iu, [actor('[Dd]onor','donated|contributed','donated|contributed','捐赠者|捐赠人','捐赠|捐献')]],
    [/(?:谁.{0,4}(?:编辑|主编)|主编是(?:谁|哪)|\b(?:who edited|who was the editor)\b)/iu, [actor('[Ee]ditor','edited','edited','编辑|主编','编审|编辑|主编')]],
    [/(?:谁.{0,6}(?:送给|赠予|送的)|\bwho (?:gave|gifted)\b)/iu, [attributedAction('gave|gifted|given','送|赠')]],
    [/(?:谁.{0,6}(?:缝|织)|哪(?:一)?位.{0,5}(?:缝|织)|\bwho (?:sewed|stitched|knitted|wove)\b)/iu, [attributedAction('sewed|sewn|stitched|knitted|wove|woven','缝|织')]],
    [/(?:谁.{0,6}(?:雕|刻)|\bwho (?:carved|engraved)\b)/iu, [attributedAction('carved|engraved','雕|刻')]],
    [/(?:谁.{0,6}(?:修|保养)|哪(?:一)?位.{0,8}(?:修|保养)|\bwho (?:repaired|fixed|serviced|restored)\b)/iu, [attributedAction('repaired|fixed|serviced|restored','修|保养'), /(?:维修|修理|保养)由[\p{Script=Han}]{2,10}负责/u]],
    [/(?:谁.{0,8}配.{0,5}钥匙|哪(?:一)?位.{0,8}锁匠.{0,5}配|\bwho (?:cut|copied) (?:the|our|my) key\b)/iu, [attributedAction('cut|copied|duplicated','配(?:的|钥匙|制)|复制')]],
    [/(?:谁.{0,5}(?:设定|确立|制定)|\bwho (?:established|defined|specified|set)\b)/iu, [attributedAction('established|defined|specified|set','设定|确立|制定|定(?:的|下)')]],
    [/(?:哪(?:一)?(?:家|间)(?:店|商店|铺|商家|供应商|厂家).{0,10}(?:买|购|订)|从哪.{0,6}(?:买|购|订)|(?:在哪里买|在哪里买到|在哪儿买)|\b(?:where|which (?:shop|store|vendor|supplier|retailer))\b.{0,64}\b(?:buy|order|bought|purchase|purchased|source|sourced)\b)/iu, [purchaseSource]],
    [/(?:品种.{0,8}(?:什么|叫什么|哪种)|什么品种|哪(?:种|个)品种|\b(?:which|what) (?:variety|cultivar|breed)\b)/iu, [namedVariety]],
    [/(?:什么|哪(?:种|个))字体|\b(?:which|what) (?:typeface|font)\b/iu, [namedTypeface]],
    [/(?:什么(?:材质|材料)(?:制|做)?|(?:材质|材料)(?:为|是)(?:哪|什么)|\b(?:what (?:material|fabric)|what (?:is|was|are|were) .{1,60} made (?:of|from))\b)/iu, [materialEvidence]],
    [/(?:什么邮箱|邮箱(?:地址)?是(?:什么|多少)|\b(?:what|which)\b.*\be-?mail address\b)/iu, [/[^\s@]+@[^\s@]+\.[a-z]{2,}/iu]],
    [/(?:电话号码|联系电话|手机号)(?:码)?(?:是|为)?(?:多少|什么)|\b(?:what(?:['’]s| is| was)|which)\s+[^.?!]{0,48}\b(?:phone|telephone|mobile) number\b/iu, [/(?:\d[\s().+-]*){7,15}/u]],
    [/(?:管理地址|ip\s*地址)(?:是|为)?(?:多少|什么|哪个)|\b(?:what(?:['’]s| is| was)|which)\s+[^.?!]{0,48}\b(?:ip|network) address\b/iu, [/\b(?:\d{1,3}\.){3}\d{1,3}\b|https?:\/\/[^\s]+|(?:[\da-f]{1,4}:){2,}[\da-f:]+/iu]],
  ];
  const asks = /[?？]|谁|什[么麼]|几|哪|多[少久重宽远高深厚长]|\b(?:who|what|which|how|when|where)\b/iu;
  // Distinguish close neighbours that embeddings tend to collapse. Only
  // veto an explicit competing qualifier, never require translation of a
  // free-form subject. Apply these to an answer clause, not a whole file.
  const kinship = [
    /女儿|闺女|\bdaughters?\b/iu, /儿子|\bsons?\b/iu, /姐妹|姐姐|妹妹|我[姐妹]|\bsisters?\b/iu, /兄弟|哥哥|弟弟|我[哥弟]|\bbrothers?\b/iu,
    /父亲|爸爸|我爸|\b(?:fathers?|dad)\b/iu, /母亲|妈妈|我妈|\b(?:mothers?|mom|mum)\b/iu,
    /伯父|叔叔|舅舅|姑父|姨父|\buncles?\b/iu, /姑姑|阿姨|姨妈|伯母|婶婶|舅妈|\baunts?\b/iu,
  ];
  // Use only explicit topics for a second look at borderline memory scores.
  // Qualifiers like "first", a colour or a weekday aren't a subject.
  const subjects = [
    ...kinship,
    /周报|\bweekly reports?\b/iu, /月报|\bmonthly reports?\b/iu,
    /包裹|快件|\b(?:parcel|package)s?\b/iu, /杂志|期刊|\b(?:magazines?|journals?)\b/iu,
    /简报|通讯刊|\b(?:newsletters?|digests?)\b/iu,
    /住宿|酒店|\b(?:accommodation|lodging|hotels?)\b/iu, /餐饮|餐费|伙食|\b(?:food|meals?|dining)\b/iu,
    /发票|\binvoices?\b/iu, /押金|保证金|\bdeposits?\b/iu,
    /航班|机票|\bflights?\b/iu, /火车|列车|\btrains?\b/iu, /公交|巴士|\bbus(?:es)?\b/iu,
    /数据库|\b(?:databases?|db)\b/iu, /服务器|\bservers?\b/iu, /备份|\bbackups?\b/iu,
  ];
  const contrasts = [
    kinship,
    [/早餐|早饭|\bbreakfast\b/iu, /午餐|午饭|\blunch\b/iu, /晚餐|晚饭|\bdinner\b/iu],
    [/押金|保证金|\bdeposits?\b/iu, /票价|门票|\b(?:tickets?|admission|fare)\b/iu, /租金|\brent(?:al)?\b/iu],
    [/发票|\binvoices?\b/iu, /收据|\breceipts?\b/iu, /合同|\bcontracts?\b/iu, /数据导出|导出.{0,3}数据|\bdata exports?\b/iu],
    [/财务|\b(?:finance|financial)\b/iu, /安全|\b(?:safety|security)\b/iu, /人事|人力资源|\b(?:hr|human resources)\b/iu],
    Object.entries(languageNames).map(([en,zh])=>new RegExp(zh+'|\\b'+en+'\\b','iu')),
    [/红色|\bred\b/iu, /蓝色|\bblue\b/iu, /绿色|\bgreen\b/iu, /黄色|\byellow\b/iu, /白色|\bwhite\b/iu, /黑色|\bblack\b/iu],
    [/主(?:机房|服务器|节点|实例|库)|\bprimary\b/iu, /备用|备机|备库|从库|\b(?:secondary|standby|replica)\b/iu],
    [/首班|第一班|\bfirst\b/iu, /末班|最后一班|\blast\b/iu],
    [/杂志|期刊|\b(?:magazines?|journals?)\b/iu, /简报|通讯刊|\b(?:newsletters?|digests?)\b/iu, /报纸|\bnewspapers?\b/iu],
    [/交通|车费|\b(?:transportation|transport|transit)\b/iu, /住宿|酒店|\b(?:accommodation|lodging|hotel)\b/iu, /餐饮|餐费|伙食|\b(?:food|meals?|dining)\b/iu],
    [/产品(?:部|组|团队)|\bproduct team\b/iu, /销售(?:部|组|团队)|\bsales team\b/iu, /法务|\blegal team\b/iu,
      /财务|\bfinance team\b/iu, /市场(?:部|组|团队)|\bmarketing team\b/iu, /研发(?:部|组|团队)|\bengineering team\b/iu],
    [/猫|\bcats?\b/iu, /狗|犬|\bdogs?\b/iu],
    [/生产环境|生产服|线上环境|\b(?:production|prod)\b/iu, /测试环境|测试服|\btest(?:ing)? (?:environment|servers?|cluster|instance)\b/iu,
      /预发环境|\bstaging\b/iu, /开发环境|\bdev(?:elopment)? environment\b/iu],
    [/数据库|\b(?:databases?|db)\b/iu, /笔记本电脑|\b(?:laptops?|notebooks?)\b/iu, /路由器|\brouters?\b/iu, /服务器|\bservers?\b/iu, /日志|\blogs?\b/iu, /汽车|车子|\bcars?\b/iu],
    [/公交|巴士|公车|\bbus(?:es)?\b/iu, /列车|火车|高铁|\btrains?\b/iu, /地铁|\b(?:subway|metro)\b/iu, /飞机|航班|机票|\b(?:flight|plane)s?\b/iu, /演出|音乐会|电影|\b(?:concert|movie|show)s?\b/iu],
    [/早上|清晨|上午|\bmorning\b|\d\s*am\b/iu, /下午|晚上|傍晚|\b(?:afternoon|evening)\b|\d\s*pm\b/iu],
    [/出发|发车|起飞|\b(?:depart(?:s|ure|ed)?|leaves?|left)\b/iu, /到达|抵达|到校|到站|\barriv(?:e|es|al|ed)\b/iu, /接送|放学|\bpick[ -]?up\b/iu],
    [/入住|\bcheck[ -]?in\b/iu, /退房|\bcheck[ -]?out\b/iu],
    [/开始|开门|\b(?:starts?|opens?|begins?)\b/iu, /结束|关门|\b(?:ends?|closes?|finishes?)\b/iu],
    [/螺丝|\bscrews?\b/iu, /扳手|\bwrenches?\b/iu, /钳子|\bpliers\b/iu, /锤子|\bhammers?\b/iu],
    [/浇水|浇灌|浇.{0,3}水|\bwater(?:ing)?\b/iu, /施肥|\bfertili[sz](?:e|ing)\b/iu],
    ['monday','tuesday','wednesday','thursday','friday','saturday','sunday'].map((day,i) =>
      new RegExp('(?:周|星期|礼拜)' + '一二三四五六日'[i] + '|\\b' + day + 's?\\b','iu')),
  ];
  function qualifierChecks(question) {
    const tests = [];
    for (const group of contrasts) {
      const wanted = group.filter(word => word.test(question));
      if (!wanted.length) continue;
      const others = group.filter(word => !wanted.includes(word));
      tests.push(text => !others.some(word => word.test(text)) || wanted.some(word => word.test(text)));
    }
    return tests;
  }
  const schedule = /早上|上午|下午|晚上|凌晨|上旬|下旬|周末|工作日|节假日|以后|之前|之后|一旦|如果|\b(?:morning|afternoon|evening|night|weekend|before|after|during|until|if|when|once)\b/iu;
  const place = /位于|放在|存放|[在到至从](?!周[一二三四五六日天]|星期|上午|下午|晚上)[^，。；]{0,22}(?:旁|边|(?<![日天时周月年钟秒])内|外|上(?!午)|下(?!午)|里|处|门|台|路|室|区|层|楼|库|站|店|网站|平台|馆|中心|大厅|抽屉|柜|街|文件夹|目录|会议室|广场|公园|学校|机场|码头)|附近|地址|https?:\/\/|\b(?:inside|outside|beside|near|behind|under|next to|across from|located|stored|folder|directory)\b|\b(?:at|in|on|to|from)\s+(?!\d|noon\b|midnight\b|monday\b|tuesday\b|wednesday\b|thursday\b|friday\b|saturday\b|sunday\b)[\p{L}]/iu;
  const actorAnswer = /(?:由|联系|交给|找|通知|咨询|负责人[是为:：])[\p{Script=Han}]{2,}|负责|主管|供应商|管理员|团队|公司|\b(?:by|ask|contact|call|notify)\s+(?:[A-Z][a-z]+|the [a-z]+)|\b(?:owner|manager|team|engineer|supplier|vendor)\b|^(?!(?:The|This|It|There|That|Each|Every|Our|My|Your|Nobody|Someone)\b)[A-Z][a-z]+\s+(?:is|was|[a-z]+s|[a-z]+ed)\b/u;
  const asksCount = /多少|几(?:[个位名本件份台组把张条只次人天周瓦顶双床瓶页扇]|小时|分钟)|\bhow (?:many|much)\b/iu;
  const asksDeposit = /(?:押金|定金|保证金).{0,8}(?:多少|几[块元])|\bhow much\b.{0,64}\bdeposit\b|\bdeposit\b.{0,20}\bhow much\b/iu;
  const asksMoney = /\bhow much (?:is|was|are|were) (?:the|a|an|my|our|breakfast|lunch|dinner|parking|admission|delivery|shipping|rent|tuition)\b|多少钱|几[块元]|(?:价[格钱]|费(?:用)?|报价|票价|租金|收费)(?:是?多少|几何)|\bhow much\b.*\b(?:cost|pay|paid|charge|spend|spent|sell|buy|rent|rental|admission|ticket|fare|fee)\b|\b(?:what|which)\b[^?!.]{0,36}\b(?:price|cost|fare|fee|rent|toll)\b/iu;
  const free = /免费|免收费用|\b(?:free of charge|free admission|costs? nothing)\b/iu;
  function visibleField(source, cap, alreadyClipped) {
    const shown = source.slice(0, cap).normalize('NFKC');
    const rest = source.slice(cap).normalize('NFKC');
    if (!rest) {
      // The registry may have clipped the raw title at exactly 120. When
      // the following character is unavailable, use only terminated tokens.
      if (!alreadyClipped || source.length < cap) return shown;
      return shown.replace(/(?:[$€£¥]\s*)?[+-]?\d+(?:[.,]\d+| \d{1,3})*[\s.,]*$/u, '')
        .replace(/[\p{L}\p{N}$€£¥.,+-]+$/u, '');
    }
    const full = shown + rest;
    let end = shown.length;
    // If the display cap splits an amount or multiplier, discard the whole
    // token. Seeing "$12" of "$12.75" does not establish a price.
    const numeric = /(?:[$€£¥]\s*)?[+-]?\d+(?:[.,]\d+| \d{3}(?!\d))*(?:e[+-]?\d+)?(?:\s*(?:hundred|thousand|million|billion|trillion|[kmb](?![a-z])|[百千万亿]+))?/giu;
    for (const m of full.matchAll(numeric)) {
      if (m.index < end && m.index + m[0].length > end) { end = m.index; break; }
    }
    let visible = full.slice(0, end);
    if (/[a-z0-9_-]/iu.test(full.charAt(end))) visible = visible.replace(/[a-z0-9_-]+$/iu, '');
    return visible;
  }
  function questionChecks(question) {
    if (!question.trim()) return [];
    if (!asks.test(question) && !/过敏|\ballerg\w+\b/iu.test(question)) return [];
    const checks = attributes.filter(([ask]) => ask.test(question)).map(([, tests]) => tests);
    if (asksDeposit.test(question)) checks.push([depositAmount]);
    else if (asksMoney.test(question)) checks.push([currency, money, free]);
    if (asksLength.test(question)) {
      if (/字符|文本|密码|口令|字数|\b(?:text|password|passcode|string|code|paragraph)\b/u.test(question)) checks.push([textLength]);
      else if (/演出|电影|影片|节目|课程|会议|旅程|乐曲|曲子|\b(?:concert|performance|show|movie|film|song|course|meeting|trip)\b/u.test(question)) checks.push([duration]);
      else checks.push([physicalLength]);
    }
    if (asksCapacity.test(question)) {
      if (/电池|电芯|\b(?:battery|cell)\b/u.test(question)) checks.push([chargeCapacity]);
      else if (/硬盘|存储|内存|\b(?:drive|disk|storage|memory)\b/u.test(question)) checks.push([storageCapacity]);
      else if (/会场|剧场|礼堂|座位|\b(?:auditorium|theat(?:er|re)|stadium|venue|hall)\b/u.test(question)) checks.push([seats]);
      else if (/水箱|瓶|水壶|\b(?:bottle|tank|jug|jar|flask)\b/u.test(question)) checks.push([volume]);
      else checks.push([volume, chargeCapacity, storageCapacity, seats]);
    }
    if (askFrequency.test(question)) checks.push([frequency]);
    else if (/多久|多长时间|(?:多少|几)(?:天|周|个月|个?工作日|个?小时|分钟|秒)|\bhow many (?:seconds?|minutes?|hours?|(?:(?:business|working) )?days?|weeks?|months?|years?)\b/iu.test(question)) {
      const unit = numberTypes.find(([ask]) => ask.test(question));
      checks.push([unit ? quantity(unit[1].source.replace(/\\b/g, '')) : elapsed]);
    }
    else if (/\bhow long\b/iu.test(question)) checks.push([elapsed, distance]);
    if (/什么格式|哪种格式|\b(?:what|which) (?:file )?format\b/iu.test(question))
      checks.push([/格式[为是:：]|(?:保存|导出|转换)为|\b(?:format(?: is|:)|pdf|csv|json|xml|yaml|zip|png|jpg|mp[34]|wav|docx|xlsx)\b/iu]);
    if (/(?:电话|手机号)(?:是|为)?多少/u.test(question)) checks.push([/(?:\d[\s().+-]*){7,15}/u]);
    if (!checks.length && /什么时候|何时|(?:^|\b(?:me|know|remember)\s+)\s*when\b/iu.test(question))
      checks.push([clock, weekday, day, month, year, frequency, schedule, duration]);
    if (!checks.length && /哪里|哪儿|何处|去哪|在哪(?![一天年个月])|(?:^|\b(?:me|know|remember)\s+)\s*where\b/iu.test(question)) checks.push([place]);
    if (!checks.length && /谁.{0,4}(?:审批|批准|审核)|\bwho (?:approves?|authorizes?|reviews?)\b/iu.test(question))
      checks.push([attributedAction('approves?|approved|authorizes?|authorized|reviews?|reviewed','审批|批准|审核')]);
    if (!checks.length && /(?:发|寄|交|送)给谁|\b(?:to whom|who (?:gets|receives))\b/iu.test(question))
      checks.push([/(?:发|寄|交|送)给[^谁\s]|接收人[是为:：]|\b(?:to|recipient is)\s+(?:the |our )?[\p{L}]+/iu]);
    if (!checks.length && /谁|(?:^|\b(?:me|know|remember)\s+)\s*who\b/iu.test(question) && !/\bwho (?:first |last |originally )?[a-z]+ed\b/u.test(question)) checks.push([actorAnswer]);
    if (/几岁|多大年纪|\bhow old\b/iu.test(question)) checks.push([quantity('岁|years? old'), year]);
    if (/学什么|什么专业|\bwhat (?:does|do|did)\b.*\bstudy\b/iu.test(question))
      checks.push([/专业|就读|攻读|学习|\b(?:studies|study|studied|majors?|majoring|major)\b/iu]);
    if (/过敏|\ballerg(?:y|ies|ic|ens?)\b/iu.test(question)) checks.push([/过敏|忌口|忌食|\b(?:allerg\w+|avoid|intoleran\w+)\b/iu]);
    if (/值班|轮值|\bon[- ]call\b/iu.test(question)) checks.push([/值班|轮值|排班|当班|\b(?:on[- ]call|rota|roster|duty|shift|pagerduty)\b/iu]);
    const counted = countEvidence(question);
    if (counted) checks.push([counted]);
    else if (!checks.length && asksCount.test(question)) checks.push([count]);
    return checks;
  }
  // Some direct requests name a field or an actor's action which has no
  // bilingual value rule yet. On an opposite-script header there is then
  // no verifiable binding for that slot. Keep open narrative, method and
  // location requests on normal semantic admission.
  function unmappedSlotEvidence(question) {
    const active = question.match(/\bwho (?:first |last |originally )?([a-z]{2,}ed)\b/u);
    if (active) return attributedAction(active[1], '(?!)');
    const field = question.match(/\bwhat (?:is|was) the ([a-z][a-z -]{1,28}?) of (?:the|our|my|this|that)\b/u);
    const chineseField = question.match(/的([\p{Script=Han}]{2,6})(?:为|是)(?:什么|多少|哪一种)\s*$/u);
    const subjectRole = question.match(/哪(?:一)?位([\p{Script=Han}]{2,5}?)(?:负责|来|给|为|做|制|修|配|编|设|接)/u);
    const term = field?.[1] || chineseField?.[1] || subjectRole?.[1];
    if (!term || /^(?:cause|reason|purpose|point|meaning|origin|result|story|problem|outcome|location|address|place|原因|目的|区别|做法|含义|意义|结果|问题|作用|位置|地点|地址)$/u.test(term)) return null;
    const label = field ? '\\b' + term + '\\b' : term;
    // A title consisting solely of the field name is not a value. Accept
    // an explicit assignment, including a labelled title plus numeric value.
    const placeholder = '(?:measured|recorded|reported|checked|calculated|shown|listed|printed|available|missing|blank|pending|under review|to be|being|not|unclear|unsure)\\b';
    const assigned = new RegExp(label + '\\s*(?:(?:[:=：]|为|是|叫)\\s*[\\p{L}\\p{N}"“+-]|(?:is|was)\\s+(?!' + placeholder + ')[\\p{L}\\p{N}"“+-])', 'iu');
    const titleLabel = new RegExp(label, 'iu');
    const scalarAnswer = /^\s*[+-]?\d+(?:[.,]\d+)?\s*(?:[%°]|[\p{L}]{1,10})?[。.;；\s]*$/u;
    return {test: (clause, title) => assigned.test(clause) || (titleLabel.test(title) && scalarAnswer.test(clause))};
  }
  function compile(query) {
    const question = normalize(query);
    const identifiers = codes(question);
    // Compile coordinated factual requests independently. Each one keeps its
    // own count noun, role or dimension, including repeated "how many" asks.
    // English relative clauses (e.g. "I met the engineer who repaired it")
    // describe someone; they do not request an actor. Keep identifiers
    // checked on those statements without applying the question policy.
    const asksQuestion = /[?？\p{Script=Han}]/u.test(question)
      || /(?:^|[,;:]\s*|\b(?:know|remember|wonder|tell me|remind me|find out)\s+)(?:how|what|which|who|when|where)\b/u.test(question.trim());
    const parts = asksQuestion ? question.split(/[?？;；]|(?:\s+(?:and|also|then)\s+|[,，、]\s*|以及|并且|和)(?=how\b|what\b|which\b|who\b|when\b|where\b|几|多[少久长]|什[么麼]|谁|哪)/u) : [];
    // In 这几天 / 那几个人, 几 is an indefinite determiner ("these few"),
    // not a request for a count. Keep the original text for score/ID checks.
    const checks = [];
    for (const part of parts) {
      const known = questionChecks(part.replace(/([这那近])几(?=[天日周年月个人位张份件次])/gu, '$1些'));
      checks.push(...known);
      if (!known.length) {
        const slot = unmappedSlotEvidence(part);
        if (slot) checks.push([slot]);
      }
    }
    const direct = asksQuestion && question.length <= 256 && asks.test(question);
    const qualifiers = direct ? qualifierChecks(question) : [];
    const relatives = direct ? kinship.filter(pattern => pattern.test(question)) : [];
    const topics = direct ? subjects.filter(pattern => pattern.test(question)) : [];
    if (!checks.length && !identifiers.length && !direct) return (_entry, corroborate = false) => !corroborate;
    return (entry, corroborate = false) => {
      if (corroborate && (!topics.length || checks.length !== 1)) return false;
      const name = entry.name && entry.name !== entry.id ? entry.name : '';
      const description = String(entry.description || '').replace(/\s+/g, ' ').trim();
      const fields = [visibleField(name, 120, true), visibleField(description, 160, false)];
      if (relatives.length === 1 && !fields.some(field => relatives[0].test(field))) return false;
      if (identifiers.some(id => !fields.some(field => codes(normalize(field)).includes(id)))) return false;
      // A question in a memory title or description does not supply an answer.
      const clauses = field => field.replace(abbreviatedDate, '$1').split(/(?<=[。！？!?;；])|\.(?:\s+|$)/u)
        .map(part => part.trim()).filter(part => part && !/[?？]$/u.test(part) && !missing.test(part));
      if (!qualifiers.every(test => test(fields[0]) && test(fields[1]))) return false;
      const body = clauses(fields[1]).filter(part => qualifiers.every(test => test(part)));
      if (corroborate) return body.some(part => topics.every(test => test.test(part))
        && checks[0].some(test => test.test(part, '')));
      if (direct && !checks.length) return fields[1] ? body.length > 0 : clauses(fields[0]).length > 0;
      const answers = [...clauses(fields[0]), ...body];
      return checks.every(tests => answers.some(clause => tests.some(test => test.test(clause, fields[0]))));
    };
  }
  return compile;
})();

const sessionSearch = (() => {
// Compare a literal local relation against a multilingual fallback. These features
// only see original query/source text. Neither language labels nor gold field IDs enter.
const segment = new Intl.Segmenter('zh', {granularity:'word'});
const stop = new Set(('which what when where who how many much long is are was were did does do the this that these those of a an by in for to and or with can could would should will after before its at on has have from named name number price cost brand manufacturer author minutes hours days seconds length maximum minimum '+
  '哪些 哪个 什么 多少 几个 怎么 如何 是否 谁 有的 是 的 有 在 从 对 与 和 后 前 需要 应该 可以 使用 规定 名字 姓名 品牌 价格 费用 几分钟 多少天 分钟 小时 时间 长度 数量 最多 最少').split(/\s+/));
const negative = /(?:并非|不是|并不|不能|未曾|未被|不含|不得|不再|没有|未获|禁止|除外|\b(?:no|not|never|neither|without|except|prohibited)\b|n['’]t\b)/i;
function words(text) {
  return [...segment.segment(normalize(text))].filter(part=>part.isWordLike).map(part=>part.segment)
    .filter(word=>!stop.has(word) && !/^\d+$/.test(word) && (word.length>1 || /[\p{Script=Han}]/u.test(word)));
}
function relation(question) {
  const q = normalize(question);
  const phrase = q.match(/\bhow many (.+?)(?=\s+(?:are|were|is|was|do|does|did|can|could|will|may|have|has|before|after|until|per|for|in|on|fit|need|require)\b|[?？]|$)/)?.[1]
    || q.match(/(?:多少|几)(?:个|张|位|名|条|台|组|份|件|本|辆|棵|枚|套|顶|双|床|瓶|页|扇)([^，。！？?]{1,14})/)?.[1];
  // An explicit quoted name or a capitalized name inside a sentence anchors the subject.
  const quoted = [...question.matchAll(/[“「《"]([^”」》"]{2,48})[”」》"]/g)].map(m=>normalize(m[1]));
  const names = [...question.matchAll(/\b[A-Z][a-z]{2,}(?:[ -][A-Z][a-z]{2,})*\b/g)]
    .filter(m=>m.index>0 && !/^(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)s?$/.test(m[0])
      && !Object.hasOwn(languageNames, normalize(m[0]))).map(m=>normalize(m[0]));
  return {han:/\p{Script=Han}/u.test(q), negative:negative.test(q), topic:words(q),
    target: phrase ? words(phrase) : [], names:[...new Set([...quoted,...names])]};
}
function requirements(query) {
  const q = normalize(query);
  const wantsNumber = /多少|几[个位张名人天小分秒行顶双床瓶页扇]|(?:最多|最少).*(?:几|多少)|\bhow (?:many|much|long)\b|\b(?:maximum|minimum) (?:length|number|size)\b/.test(q);
  const asksMeasurement = /(?:什么|是多少|几何|\bwhat(?:'s| is| are)\b).*(?:价格|费用|时长|长度|\b(?:price|cost|length|duration)\b)|(?:价格|费用|时长|长度).*(?:多少|几何)/.test(q);
  const numeric = wantsNumber || asksMeasurement;
  const unit = numeric && numberTypes.find(([ask]) => ask.test(q));
  const number = !numeric ? null : unit ? new RegExp(value + '\\s*(?:' + unit[1].source.replace(/\\b/g, '') + ')(?![a-z])', 'i')
    : /\bhow long\b/iu.test(q) ? new RegExp(count.source+'|'+implicitDuration.source,'iu') : count;
  const currency = /价格|费用|多少钱|\bhow much (?:is|was|are|were)\b|\b(?:price|cost)\b/.test(q) && numeric;
  const numberPattern = currency ? new RegExp('(?:' + number.source + '|[$€£￥¥]\\s*' + value + ')', 'i') : number;
  return {relation:relation(query), ids:codes(q), number:numberPattern, attrs:attrs.filter(([ask]) => ask.test(q)).map(([, evidence]) => evidence)};
}
function supported(need, clause) {
  const text = normalize(clause);
  const hasEvidence = part => {
    const present = need.ids.length ? codes(part) : [];
    return need.ids.every(id => present.includes(id)) && (!need.number || need.number.test(part))
      && need.attrs.every(pattern => pattern.test(part));
  };
  const r = need.relation;
  const answers = part => need.evidence({description:part});
  if (!(need.number || need.attrs.length || r.names.length || r.negative)) return hasEvidence(text) && answers(clause);
  const parts = clause.split(/[,，、]|(?:然而|而是|但(?:是)?|而非)|\b(?:but|whereas|rather than|instead of)\b/iu);
  return parts.some(original => {
    const part = normalize(original);
    if (!hasEvidence(part) || negative.test(part) !== r.negative || !r.names.every(name => part.includes(name))) return false;
    // A translated count noun normally has no literal overlap. The model
    // has already nominated this window. Keep its typed value, IDs, names
    // and polarity mandatory in the same visible clause.
    const translated = r.han ? !/\p{Script=Han}/u.test(part) && /[a-z]{2}/u.test(part) : /\p{Script=Han}/u.test(part);
    return (translated || (r.target.every(term => part.includes(term))
      && (need.ids.length || r.names.length || r.target.length || r.topic.some(term => part.includes(term))))) && answers(original);
  });
}
function supportsSnippet(need, text) {
  const clauses = [...text.matchAll(/[^。！？!?;；\n.]+(?:\.(?=\d)[^。！？!?;；\n.]*)*/gu)].map(m => ({start:m.index,end:m.index+m[0].length,text:m[0]}));

  for (let start = 0; start < text.length; start += 80) {
    const end = start + 96;

    for (const clause of clauses) {
      let left = Math.max(start, clause.start);
      let right = Math.min(end, clause.end);
      if (left >= right) continue;
      // A clipped Latin identifier or numeral cannot prove a shorter, different one.
      const token = /[a-z0-9_-]/i;
      if (left > 0 && token.test(text.charAt(left-1))) while (left < right && token.test(text.charAt(left))) left++;
      if (right < text.length && token.test(text.charAt(right))) while (right > left && token.test(text.charAt(right-1))) right--;
      if (left < right && supported(need,text.slice(left,right))) return true;
    }

    if (end >= text.length) break;
  }
  return false;
}
  return Object.freeze({
    id:'embeddinggemma2-session-question-k10-dev-v5', limit:10,
    hasSnippetConstraint(query) {
      // Broaden recall for explicit questions, while keeping keyword searches on the original path.
      const text = query.trim();
      if (/[?？][”’」』"']?$/.test(text) ||
          /(?:为什么|为何|怎么|如何|什么|谁|哪里|哪儿|哪些|哪个|哪种|何时|几时|多久|多少|是否|能否)|[吗么呢]$/.test(text) ||
          /^(?:who|whom|whose|what|which|where|when|why|how)\b/i.test(text) ||
          /^(?:can|could|would|should|do|does|did|is|are|was|were|will|has|have)\s+(?:i|we|you|they|he|she|it|the|my|our|your|this|that|these|those)\b/i.test(text)) return true;
      const need = requirements(query);
      return Boolean(need.ids.length || need.number || need.attrs.length || need.relation.names.length || need.relation.negative);
    },
    rank:(score,count)=>score - .02 * Math.log(Math.max(1,count)),
    accepts:query=>{ const need={...requirements(query),evidence:automaticMemoryEvidence(query)}; return snippet=>supportsSnippet(need,snippet); }
  });
})();

function createSemanticCoarsePolicy({ identify, normalize, terms, readScoreEvidence, explicitMemory = false, sessionFields = false, sessionReference = false, partialLexicalFields = false }) {
  if(typeof readScoreEvidence!=='function')throw TypeError('semantic.scorer_reader_required');
  const issuedDecisions = new WeakMap();
  if ([identify, normalize, terms].some(value => typeof value !== 'function')) throw TypeError('composite.host_invalid');
  async function evaluate(options) {
    const steps = evaluateSteps(options);
    let step = steps.next();
    while (!step.done) step = steps.next(await step.value);
    return step.value;
  }
  // A yielded operation is an authorization or source I/O boundary. With a checked
  // memory batch, field selection runs synchronously between start and finish.
  function* evaluateSteps({ query, rows, lexical, scoreEntries, poolComplete, context, windowContext, modelFingerprint, scopeId, signal, deadline, resolve, beforeVerify }) {
    if (!Array.isArray(rows) || !Array.isArray(lexical) || !Array.isArray(scoreEntries) || rows.length !== scoreEntries.length
      || typeof poolComplete !== 'boolean' || !Windowing.isRequest(windowContext,context) || modelFingerprint!==CONTRACT.modelFingerprint || rows.length > 4096 || rows.some(row=>typeof row.fieldKey!=='string'||typeof row.order!=='string') || typeof resolve !== 'function' || typeof beforeVerify !== 'function' || !Number.isFinite(deadline)) throw TypeError('composite.request_invalid');
    const accepted = rows.map(() => null), lexicalDecisions = new Map(), metadataDecisions = new Map(), lexicalWindowIndices = new Map(), metadataWindowIndices = new Map();
    if(typeof query!=='string'||!query.trim()||!normalize(query).trim()||typeof scopeId!=='string'||!scopeId)throw TypeError('semantic.policy_query_invalid');
    const abort=()=>{if(signal?.aborted)throw signal.reason===undefined?Object.assign(Error('semantic.policy_aborted'),{code:'ABORT_ERR'}):signal.reason;};
    const batched = checkedMemoryResolvers.has(resolve);
    let started=false;
    const verify=async event=>{abort();if(started)windowContext.assertPool(rows);await beforeVerify(event);abort();if(started)windowContext.assertPool(rows);};
    yield verify({phase:'start',index:null,source:null});
    windowContext.begin(context,query,scopeId,modelFingerprint,rows);
    started=true;
    const evidenceReads=new Map(),scores=scoreEntries.map((entry,n)=>{if(entry===null)return null;if(!entry||!Number.isSafeInteger(entry.index)||entry.index<0)throw Error('semantic.score_evidence_invalid');let proof=evidenceReads.get(entry.result);if(!proof){proof=readScoreEvidence(entry.result,{query,scopeId,modelFingerprint});evidenceReads.set(entry.result,proof);}if(entry.index>=proof.scores.length)throw Error('semantic.score_evidence_invalid');windowContext.assertScore(rows[n],proof.docs[entry.index],proof.identities[entry.index],proof.encodedTexts[entry.index]);return proof.scores[entry.index];});
    const required = identify(query), phrase = normalize(query), effective = [...new Set(terms(query).filter(x => typeof x === 'string' && !x.startsWith('#')).map(normalize))];
    // When the query labels an uppercase code as a literal, its spelling is
    // part of the request. Ordinary paraphrases and unlabelled acronyms stay semantic.
    const literalCodes = [...query.normalize('NFKC').matchAll(/(?:标记|代号|编号|关键字|(?:关键|独有|唯一|检索|搜索)词|\b(?:literal|marker|identifier|keyword|token)(?=\s*:))(?:\s*:\s*|\s+)([A-Z][A-Z0-9_]{1,63})(?![\w:-])/g)].map(match => match[1].toLowerCase());
    function hasLiteralCodes(text) {
      if (!literalCodes.length) return true;
      const words = new Set(text.normalize('NFKC').toLowerCase().match(/[a-z0-9_]+(?:[-:][a-z0-9_]+)*/g));
      return literalCodes.every(code => words.has(code));
    }
    const strong = text => {
      if (!hasLiteralCodes(text)) return {eligible:false, reason:'literal-mismatch'};
      const sourceIds = identify(text);
      if (required.some(id => !sourceIds.includes(id))) return { eligible: false, reason: 'identifier-mismatch' };
      const normalized = normalize(text);
      return { eligible: true, reason: required.length ? 'all-identifiers-same-field' : normalized.includes(phrase) ? 'exact-phrase-same-field'
        : effective.length && effective.every(term => normalized.includes(term)) ? 'all-effective-terms-same-field' : null };
    };
    const fullSources = new Map(), fieldSources = new Map(), eligible = rows.map(() => true);
    let sourceUnknown = false;
    function* resolved(index, wholeField) {
      abort();
      if (Date.now() >= deadline) { sourceUnknown = true; return null; }
      let source;
      if (wholeField && fullSources.has(index)) source = fullSources.get(index);
      else if (batched) source = resolve(index, wholeField);
      else source = yield resolve(index, wholeField);
      if (batched) windowContext.assertPool(rows);
      else yield verify({ phase: 'resolved', index, source });
      if(source)windowContext.assertSource(source,wholeField,context,rows[index]);
      if (wholeField && source) fullSources.set(index, source);
      return source;
    }
    // Body rows retain the producer's full-ID source filter. Metadata has a
    // separate field lifecycle, so prove all remaining field eligibility before
    // cutting global K. A rejected metadata ID may never consume the K slot.
    if (required.length || literalCodes.length) for (let index = 0; index < rows.length; index++) {
      let source = fieldSources.get(rows[index].fieldKey);
      if (!source) { source = yield* resolved(index, true); if (source) fieldSources.set(rows[index].fieldKey, source); }
      if (!source) { eligible[index] = null; sourceUnknown = true; }
      else { fullSources.set(index, source); eligible[index] = hasLiteralCodes(source.fieldText) && required.every(id => identify(source.fieldText).includes(id)); }
    }
    // A partially encoded or truncated eligible corpus cannot establish a
    // global winner. Deterministically excluded IDs need no vector or score.
    const globalComplete = poolComplete === true && !sourceUnknown && scores.every((score, index) => eligible[index] === false || Number.isFinite(score));
    for(let i=0;i<eligible.length;i++)if(eligible[i]===false)accepted[i]=false;
    if(globalComplete)accepted.fill(false);
    // A lexical hit names a particular field. Its best window is known once
    // every eligible window of that field has a score and the source pool is intact.
    const allowFieldRanking = partialLexicalFields && poolComplete && !sourceUnknown;
    const incompleteFields = new Set();
    if (!globalComplete && allowFieldRanking) {
      rows.forEach((row, index) => {
        if (eligible[index] && !Number.isFinite(scores[index])) incompleteFields.add(row.fieldKey);
      });
    }
    const order = globalComplete || allowFieldRanking ? scores.map((score, index) => ({ score, index })).filter(item => eligible[item.index] === true && !incompleteFields.has(rows[item.index].fieldKey))
      .sort((a, b) => b.score - a.score || rows[a.index].order.localeCompare(rows[b.index].order) || a.index - b.index) : [];
    const bestByField = new Map();
    for (const item of order) {
      const field = rows[item.index].fieldKey;
      if (!bestByField.has(field)) bestByField.set(field, item);
    }
    let nominees = order.slice(0, CONTRACT.topK);
    // Additional fields only help when the projected snippet can disqualify an unrelated field.
    const expandSession = sessionFields && sessionSearch.hasSnippetConstraint(query);
    if (globalComplete && expandSession) {
      const counts = new Map();
      for (const row of rows) counts.set(row.fieldKey, (counts.get(row.fieldKey) || 0) + 1);
      const rank = item => sessionSearch.rank(item.score, counts.get(rows[item.index].fieldKey));
      nominees = [...bestByField.values()].filter(item => item.score >= CONTRACT.threshold)
        .sort((a,b)=>rank(b)-rank(a)).slice(0,sessionSearch.limit);
    }
    const selected = globalComplete ? nominees.map(item=>item.index) : [], work = new Map(), requiredWork = [], strongEvidence = [];
    function* evidence(index, wholeField, role, lexicalKey = null) {
      let source = yield* resolved(index, wholeField);
      if (!source) { sourceUnknown = true;if(role==='semantic')accepted[index]=null; if (lexicalKey !== null) lexicalDecisions.set(lexicalKey, null); if(rows[index].metadata)metadataDecisions.set(rows[index].fieldKey,null); return; }
      const classification = strong(source.fieldText);
      if (!classification.eligible) { if (lexicalKey !== null) lexicalDecisions.set(lexicalKey, false); if (rows[index].metadata) metadataDecisions.set(rows[index].fieldKey, false); return; }
      if (classification.reason) {
        // The frozen policy removes strong fields after choosing K. Keep their
        // lexical evidence, without adding semantic RRF weight or refilling K.
        if (lexicalKey !== null) lexicalDecisions.set(lexicalKey, true);
        if (rows[index].metadata) metadataDecisions.set(rows[index].fieldKey, true);
        strongEvidence.push({ index, role, fieldKey: rows[index].fieldKey, reason: classification.reason }); return;
      }
      if (role === 'weak-lexical' || role === 'metadata') {
        const choice = globalComplete || role === 'weak-lexical' ? bestByField.get(rows[index].fieldKey) : null;
        if (!choice) { sourceUnknown = true; if (lexicalKey !== null) lexicalDecisions.set(lexicalKey, null); if (rows[index].metadata) metadataDecisions.set(rows[index].fieldKey, null); return; }
        const previous = source; index = choice.index; source = yield* resolved(index, false);
        if (!source) { sourceUnknown = true; if (lexicalKey !== null) lexicalDecisions.set(lexicalKey, null); if (rows[index].metadata) metadataDecisions.set(rows[index].fieldKey, null); return; }
        if (['sourceId','field','revision','epoch','sourceRevision'].some(key => source.identity[key] !== previous.identity[key])) throw Error('composite.window_source_changed');
      }
      const key = hash([source.identity, source.text]);
      // The actual producer may run in a fixture VM. Copy its trusted data-only
      // identity into this realm; bridge validation still rejects non-data DTOs.
      if (!work.has(key)) work.set(key, { source: { identity: JSON.parse(JSON.stringify(source.identity)), text: source.text }, uses: [] });
      work.get(key).uses.push({ index, role, lexicalKey, metadataKey: rows[index].metadata ? rows[index].fieldKey : null });
    }
    // Select K before strong bypass. Never refill the K budget after bypass.
    for (const index of selected) yield* evidence(index, false, 'semantic');
    // Explicit memory lookup can answer with several distinct facts. A strong
    // top lexical match keeps the existing no-refill behavior.
    if (explicitMemory && selected.length && !strongEvidence.length && !sourceUnknown) {
      const seen = new Set([rows[selected[0]].fieldKey]);
      for (const item of order.slice(1)) {
        if (seen.size >= 3 || item.score < CONTRACT.threshold) break;
        const key = rows[item.index].fieldKey;
        if (seen.has(key)) continue;
        seen.add(key);
        selected.push(item.index);
        yield* evidence(item.index, false, 'semantic');
      }
    }
    for (const item of lexical) {
      if (!Number.isSafeInteger(item.index) || item.index < 0 || item.index >= rows.length) { lexicalDecisions.set(item.key, null); sourceUnknown = true; continue; }
      windowContext.assertWeak(item.key,rows[item.index]);
      if (!lexicalDecisions.has(item.key)) yield* evidence(item.index, true, 'weak-lexical', item.key);
    }
    // Metadata supplement is a distinct same-field consumer, never a session
    // exemption. All supplied metadata fields need an explicit verdict.
    const seenMetadata = new Set();
    for (let index = 0; index < rows.length; index++) if (rows[index].metadata && !seenMetadata.has(rows[index].fieldKey)) {
      seenMetadata.add(rows[index].fieldKey); yield* evidence(index, true, 'metadata');
    }
    const items = [...work.values()];
    for (const item of items) for (const use of item.uses) requiredWork.push({ index: use.index, role: use.role, identity: item.source.identity });
    // Each exact admitted window consumes its own already-computed cosine.
    // No extra inference and no independent window search after a rejection.
    const results=items.map(item=>{const values=item.uses.map(use=>scores[use.index]);
      if(values.some(value=>!Number.isFinite(value)))return {accepted:null,score:null,cached:false};
      if(values.some(value=>value < -1.00001||value > 1.00001||Math.abs(value-values[0])>1e-12))throw Error('bge.window_score_mismatch');
      return {accepted:values[0]>=CONTRACT.threshold,score:values[0],cached:false};});
    const verified={status:results.every(result=>result.accepted!==null)?'complete':'partial',results,
      coverage:{complete:results.every(result=>result.accepted!==null),total:items.length,completed:results.filter(result=>result.accepted!==null).length}};
    if (!Array.isArray(verified.results) || verified.results.length !== items.length) throw Error('composite.verifier_shape');
    yield verify({ phase: 'finish', index: null, source: null });
    const finished = globalComplete && !sourceUnknown && verified.coverage?.complete === true && Date.now() < deadline;
    const useReference = finished && expandSession && sessionReference;
    let minimumWindowScore = CONTRACT.threshold;
    if (useReference && evidenceReads.size) {
      const reference = evidenceReads.values().next().value.referenceMean;
      if (!Number.isFinite(reference) || [...evidenceReads.values()].some(proof => proof.referenceMean !== reference))
        throw Error('semantic.reference_evidence_invalid');
      minimumWindowScore = Math.max(CONTRACT.threshold, reference + .07);
    }
    for (let n = 0; n < items.length; n++) {
      const result = verified.results[n];
      if (![true, false, null].includes(result.accepted)) throw Error('composite.verdict_invalid');
      // The host's accepted value must implement this precise frozen policy.
      if (result.accepted !== null && (typeof result.score !== 'number' || !Number.isFinite(result.score) || result.accepted !== (result.score >= CONTRACT.threshold))) throw Error('composite.policy_mismatch');
      const admitted = result.accepted === true ? result.score >= minimumWindowScore : result.accepted;
      for (const use of items[n].uses) {
        if (use.role === 'semantic') accepted[use.index] = admitted;
        if (use.lexicalKey !== null) { lexicalDecisions.set(use.lexicalKey, admitted); if (admitted === true) lexicalWindowIndices.set(use.lexicalKey, use.index); }
        if (use.metadataKey !== null) { metadataDecisions.set(use.metadataKey, admitted); if (admitted === true) metadataWindowIndices.set(use.metadataKey, use.index); }
      }
    }
    const policyId=expandSession?sessionSearch.id+(useReference?'-reference-v1':''):explicitMemory?'embeddinggemma2-memory-distinct-k3-cos070-v1':CONTRACT.id;
    const decision=Object.freeze({policyId:literalCodes.length?policyId+'-literal-v1':policyId,purpose:'search-relevance',answerability:'not-assessed',complete:finished,status:finished?'evaluated':'partial',
      counts:Object.freeze({candidates:rows.length,eligible:eligible.filter(x=>x===true).length,excludedIdentifiers:eligible.filter(x=>x===false).length,selected:selected.length,weakWindows:lexicalWindowIndices.size,metadataWindows:metadataWindowIndices.size})});
    issuedDecisions.set(decision,{context,validatePool:()=>{windowContext.assertPool(rows);for(const result of evidenceReads.keys())readScoreEvidence(result,{query,scopeId,modelFingerprint});},semanticAccepted:accepted.slice(),weakAccepted:new Map(lexicalDecisions),metadataAccepted:new Map(metadataDecisions),
      weakWindowIndices:new Map(lexicalWindowIndices),metadataWindowIndices:new Map(metadataWindowIndices),globalSelectedIndices:selected.slice(),globalCoarseComplete:globalComplete});
    return decision;
  }
  const lookup=(decision,context)=>{const stored=issuedDecisions.get(decision);if(!stored||stored.context!==context)throw Error('semantic.policy_context_invalid');stored.validatePool();return stored;};
  return Object.freeze({ evaluate,contract:CONTRACT,dispose:(decision,context)=>{const stored=issuedDecisions.get(decision);if(!stored||stored.context!==context)throw Error('semantic.policy_context_invalid');issuedDecisions.delete(decision);},decisions:(decision,context)=>{const stored=lookup(decision,context);return {semanticAccepted:stored.semanticAccepted.slice(),weakAccepted:new Map(stored.weakAccepted),metadataAccepted:new Map(stored.metadataAccepted),weakWindowIndices:new Map(stored.weakWindowIndices),metadataWindowIndices:new Map(stored.metadataWindowIndices),globalSelectedIndices:stored.globalSelectedIndices.slice(),globalCoarseComplete:stored.globalCoarseComplete};} });
}
return {CONTRACT,sessionSearch,automaticMemoryEvidence,createSemanticCoarsePolicy:options=>createSemanticCoarsePolicy({...options,readScoreEvidence})};

})();
const SemanticAdmissionRequest = (() => {
// Trusted in-process adapter for consumers. Fields are original authorized text,
// never projected DTO slices. Authority remains in verifyField/beforeVerify.
const W=typeof SemanticOriginalWindows==='undefined'?null:SemanticOriginalWindows,{createSemanticCoarsePolicy,CONTRACT}=SemanticWindowPolicy;
function create({query,scopeId,identify,normalize,terms,readScoreEvidence,explicitMemory=false,modelFingerprint=CONTRACT.modelFingerprint,maxRows=4096}){
 if(!Number.isSafeInteger(maxRows)||maxRows<1||maxRows>4096)throw Error('semantic.request_limit_invalid');
 const windowContext=W.createRequest({query,scopeId,modelFingerprint}),context=windowContext.context,policy=createSemanticCoarsePolicy({identify,normalize,terms,readScoreEvidence,explicitMemory}),fields=new Map(),rowFields=[],rows=[],sources=[],docs=[],identities=[];let disposed=false,decision=null,truncated=false;
 const active=()=>{if(disposed)throw Error('semantic.request_disposed');};
 function addField(source,{kind='raw-original-v1',order,identityForWindow}={}){active();if(decision)throw Error('semantic.request_already_evaluated');if(!source||typeof source.text!=='string'||!Array.isArray(order))throw Error('semantic.field_invalid');const snapshot={identity:{...source.identity},text:source.text},token=windowContext.captureField(snapshot.identity,snapshot.text,kind),key=windowContext.weakKey(token),entry={token,key,snapshot,indices:[]};fields.set(key,entry);
  const push=(window,cacheText)=>{if(rows.length>=Math.min(4096,maxRows)){truncated=true;return false;}const identity=identityForWindow?identityForWindow(window.identity):['original-field',...['sourceId','field','revision','epoch','sourceRevision','start','end'].map(k=>window.identity[k])],row=windowContext.row(window,order,identity);entry.indices.push(rows.length);rows.push(row);sources.push(window);rowFields.push(entry);docs.push(cacheText);identities.push(identity);return true;};
  if(kind==='canonical-message-v3'){outer:for(const shard of windowContext.canonicalSlices(token))for(const part of W.rawSlices(shard.text)){if(!push(windowContext.canonicalWindow(token,shard,part.start,part.end-part.start),part.text))break outer;}}
  else for(const part of windowContext.rawSlices(token))if(!push(windowContext.rawWindow(token,part.start,part.end),part.text))break;
  return key;
 }
 async function evaluate(scored,{poolComplete,lexicalFields=[],deadline,signal,verifyField,beforeVerify,verifyBatch}={}){active();if(decision)throw Error('semantic.request_already_evaluated');if(typeof verifyField!=='function'||typeof beforeVerify!=='function')throw Error('semantic.authority_missing');const lexical=[];for(const key of lexicalFields){const field=fields.get(key);if(!field)throw Error('semantic.weak_field_invalid');if(field.indices.length)lexical.push({key,index:field.indices[0]});else truncated=true;}
  function validate(field,current) {
    if(!current || current.text!==field.snapshot.text || ['sourceId','field','revision','epoch','sourceRevision'].some(k=>current.identity?.[k]!==field.snapshot.identity[k])) throw Error('semantic.source_changed');
  }
  const captured = (index, whole) => whole ? windowContext.wholeSource(rowFields[index].token) : sources[index];
  let resolve = async (index,whole) => {
    const field=rowFields[index],current=await verifyField(field.snapshot,whole?'whole':'window');
    if(current===null)return null;
    validate(field,current);
    return captured(index,whole);
  };
  if (verifyBatch !== undefined) {
    const batch = [...fields.values()];
    if (!explicitMemory || typeof verifyBatch !== 'function' || batch.some(f=>f.snapshot.identity.field!=='memory.metadata')) throw Error('semantic.invalid_memory_batch');
    const checkBoundary = beforeVerify;
    beforeVerify = async event => {
      await checkBoundary(event);
      const current = await verifyBatch(batch.map(f=>f.snapshot));
      if (!Array.isArray(current) || current.length !== batch.length) throw Error('semantic.source_changed');
      batch.forEach((field,i)=>validate(field,current[i]));
    };
    resolve = captured;
    checkedMemoryResolvers.add(resolve);
  }
  try {
    decision=await policy.evaluate({query,scopeId,modelFingerprint,windowContext,context,rows,lexical,scoreEntries:rows.map((_,index)=>scored?{result:scored,index}:null),poolComplete:poolComplete===true&&!truncated,signal,deadline,resolve,beforeVerify});
  } finally {
    checkedMemoryResolvers.delete(resolve);
  }
  return decision;
 }
 function read(){active();if(!decision)throw Error('semantic.request_not_evaluated');const d=policy.decisions(decision,context),weakAccepted=new Map(),weakWindowIndices=new Map(),metadataAccepted=new Map(),metadataWindowIndices=new Map();for(const [key,f]of fields){if(d.weakAccepted.has(key))weakAccepted.set(key,d.weakAccepted.get(key));if(d.weakWindowIndices.has(key))weakWindowIndices.set(key,d.weakWindowIndices.get(key));const fieldKey=windowContext.fieldKey(f.token);if(d.metadataAccepted.has(fieldKey))metadataAccepted.set(key,d.metadataAccepted.get(fieldKey));if(d.metadataWindowIndices.has(fieldKey))metadataWindowIndices.set(key,d.metadataWindowIndices.get(fieldKey));}return {...d,weakAccepted,weakWindowIndices,metadataAccepted,metadataWindowIndices};}
 return Object.freeze({addField,evaluate,read,inputs:()=>{active();return {policyContext:windowContext,docs:docs.slice(),identities:identities.map(v=>Array.isArray(v)?v.slice():v),rowCount:rows.length,truncated};},window:index=>{active();if(!Number.isSafeInteger(index)||!sources[index])throw Error('semantic.window_invalid');const s=sources[index];return {identity:{...s.identity},text:s.text};},fieldAt:index=>{active();return rowFields[index]?.key??null;},dispose:()=>{if(disposed)return;if(decision)policy.dispose(decision,context);disposed=true;fields.clear();for(const list of [rows,sources,rowFields,docs,identities])list.length=0;decision=null;}});
}
return {create,CONTRACT};

})();


  return Object.freeze({create,vectorSpaceFor,assessAdmission,searchPolicy,structuredIds,structuredIdMatches,readScoreEvidence,windowPolicy:SemanticWindowPolicy,admissionRequest:SemanticAdmissionRequest,hasScoreEvidence:result=>scoreEvidenceRecords.has(result)});
})(require('node:crypto'));

// Compatibility aliases share the scorer's closed reader; no caller-supplied issuer.
const SemanticWindowPolicy=SemanticRetrieval.windowPolicy;
const SemanticAdmissionRequest=SemanticRetrieval.admissionRequest;
// Registration is data only; readiness is evaluated exclusively by the host.
const SemanticPolicyConsumers=new Set();
