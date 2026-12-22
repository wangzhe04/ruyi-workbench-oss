// Real search destinations own admission. Neither JSON/model arguments nor an
// index scope label can issue this private, per-call disclosure capability.
const SessionFullTextConsumers = ((c, AsyncLocalStorage) => {
  const fail=suffix=>Object.assign(Error('session_search.'+suffix),{code:'session_search.'+suffix,apiCode:'session_search.'+suffix,statusCode:409});
  const hash=value=>c.createHash('sha256').update(JSON.stringify(value)).digest('hex');
  const clone=value=>structuredClone(value);
  // 151 阶段 2F:逐来源的权威读原来按「4 个一批、等这批最慢的那个」推进,负载下一批里一次慢 I/O 就让另外三路空等。
  // 改为宽度固定的滑动窗口:同时在飞的仍不超过 width;任一失败就不再起新的,已起的照样等完;结果按原顺序返回,
  // 调用方按原来的「第一个失败」口径取错。每一条来源照旧各读一遍,复核点与修前一一对应。
  const POOL_WIDTH=8;
  async function settledPool(items,work,width=POOL_WIDTH){const out=new Array(items.length);let next=0,failed=false;
    const lane=async()=>{while(!failed&&next<items.length){const at=next++;try{out[at]={status:'fulfilled',value:await work(items[at])};}catch(reason){out[at]={status:'rejected',reason};failed=true;}}};
    await Promise.all(Array.from({length:Math.min(width,items.length)},lane));return out.filter(Boolean);}
  function create(host) {
    const local=new AsyncLocalStorage(),issued=new WeakMap(),threadPreviews=new Map();
    const required=['readConfig','configGeneration','uiAuthority','modelAuthority','source','catalog','metadata','projectKey','terms','redact','bindIndex'];
    if(required.some(name=>typeof host?.[name]!=='function')||!host.privacy)throw fail('host_invalid');
    const source=host.source(),privacy=host.privacy,sourceSerial=typeof host.sourceSerial==='function'?host.sourceSerial:null;
    if(['epoch','scan','sequence','inspect'].some(name=>typeof source[name]!=='function'))throw fail('source_unavailable');
    const selectedMethod=config=>config.semanticRetrievalV1!==false&&typeof SemanticRuntimeTransportProof!=='undefined'&&typeof SemanticRuntimeTransportProof.method==='function'?SemanticRuntimeTransportProof.method():null;
    function current(token=local.getStore()) {const cap=issued.get(token);if(!cap||cap.closed)throw fail('scope_required');cap.assert();return cap;}
    function projectFilter(value) {if(value===undefined||value===null||value==='')return null;if(typeof value!=='string'||!/^project:[a-f0-9]{16}$/.test(value))throw fail('project_invalid');return value;}
    async function enter(kind,authority,filter,work,exactSid=null,threadSearch=false,limits=null) {
      const startedAt=Date.now(),selectedFilter=projectFilter(filter),policy=privacy.disclosurePolicyGuard(),generation=host.configGeneration(),config=await host.readConfig();policy();
      if(host.configGeneration()!==generation)throw fail('destination_changed');const grant=await authority(config);policy();
      if(!grant||typeof grant.assert!=='function'||typeof grant.revalidate!=='function'||typeof grant.scopeId!=='string')throw fail('destination_invalid');
      if(exactSid&&grant.scopeId!==exactSid)throw fail('destination_changed');
      const token=Object.freeze({}),cap={kind,config,generation,grant,startedAt,method:selectedMethod(config),semanticEpoch:selectedMethod(config)?SemanticRuntimeTransportProof.lifecycle():null,relatedMetadata:null,filter:selectedFilter,exactSid,sources:new Map(),disclosed:new Set(),disclosures:[],attachmentChecks:[],indexState:null,leases:[],closed:false,emitted:false};
      cap.threadSearch=threadSearch;cap.preparedSessions=0;
      cap.access=Object.freeze({scopeId:grant.scopeId,revision:hash([c.randomBytes(24).toString('hex'),generation,cap.filter])});
      // 150 号文 S6:逐源比对 sequence 原来是 O(N),又被乘进逐行/逐 shard 的 check。来源宿主给了进程内写计数器
      // (sourceSerial:任何会话的写序号/头写/删除墓碑/权限与桌面覆盖表变动都推它)时,计数器没动就只比对本 scope 新授权、
      // 还没比过的那几条;动了才整表逐源比对。没有计数器的宿主(单文件 vm 夹具)照旧每次整表比对。
      cap.checkedSerial=null;cap.unchecked=new Set();
      const compareSources=ids=>{for(const sid of ids){const row=cap.sources.get(sid);if(row&&source.sequence(sid)!==row.sequence)throw fail('source_changed');}};
      cap.assert=()=>{if(cap.closed||local.getStore()!==token||host.configGeneration()!==generation||cap.method!==selectedMethod(config)||cap.method&&cap.semanticEpoch!==SemanticRuntimeTransportProof.lifecycle())throw fail('destination_changed');policy();grant.assert();
        const serial=sourceSerial?sourceSerial():null;
        if(serial===null||serial!==cap.checkedSerial){compareSources(cap.sources.keys());cap.unchecked.clear();cap.checkedSerial=serial;}
        else if(cap.unchecked.size){compareSources(cap.unchecked);cap.unchecked.clear();}};
      // 有别的聊天正在写时，整库核对等不到安静的一刻；调用方分批重来时只给出要搜的那几条(见 searchSettledThreads)。
      if(limits){cap.threadSearch=true;cap.searchCatalog=cap.restingCatalog=limits.ids;cap.lexicalOnly=limits.lexicalOnly===true;cap.totals=limits.totals||null;}
      issued.set(token,cap);
      return local.run(token,async()=>{try{cap.assert();const value=await(kind==='model'||kind==='observation'?privacy.withPolicy(grant.scopeId,work):work());if(!cap.emitted){await final(cap);assertIndexState(cap);}return value;}finally{for(const release of cap.leases.splice(0))release();cap.closed=true;cap.sources.clear();cap.unchecked.clear();cap.disclosed.clear();cap.disclosures.length=0;cap.attachmentChecks.length=0;grant.close?.();}});
    }
    async function refreshAuthorizedEpoch(sid,token,access) {
      const cap=current(token);if(access.revision!==cap.access.revision||access.scopeId!==cap.access.scopeId)throw fail('scope_changed');
      if(cap.exactSid&&sid!==cap.exactSid)return null;
      await cap.grant.revalidate();cap.assert();const selected=await source.inspect(sid);cap.assert();
      if(!selected||selected.head.kind==='steward'||selected.head.rawKind==='steward')return null;
      const metadata=host.metadata(selected.head),project=host.projectKey(metadata.cwd);
      if(cap.filter&&project!==cap.filter)return null;
      const prior=cap.sources.get(sid);if(prior&&(prior.epoch!==selected.epoch||prior.sequence!==selected.sequence))throw fail('source_changed');
      cap.sources.set(sid,{...selected,metadata});cap.unchecked.add(sid);return selected.epoch;
    }
    async function authorize(sid,token,access){return await refreshAuthorizedEpoch(sid,token,access)!==null;}
    function authorizedInScope(sid,cap,access) {const row=cap.sources.get(sid);return (!cap.exactSid||sid===cap.exactSid)&&access.revision===cap.access.revision&&!!row&&(!cap.filter||host.projectKey(row.metadata.cwd)===cap.filter)&&source.sequence(sid)===row.sequence;}
    function assertAuthorized(sid,token,access){return authorizedInScope(sid,current(token),access);}
    function assertAuthorizedSet(sids,token,access){
      const cap=current(token);
      return sids.every(sid=>authorizedInScope(sid,cap,access));
    }
    function authorizedEpoch(sid,token,access) {if(!assertAuthorized(sid,token,access))return null;return current(token).sources.get(sid).epoch;}
    function authorizedEmpty(sid,token,access) {return assertAuthorized(sid,token,access)&&current(token).sources.get(sid).head.messageCount===0;}
    async function final(cap,completeAttachmentCheck=true) {
      cap.assert();await cap.grant.revalidate();cap.assert();
      // 披露前的权威复核对本 scope 授权过的【每一条】来源重读 epoch:元数据(标题、相关线程、存在与否)可以不经
      // disclose 就进到输出(13k 的 relatedThreads 取自 metadata()),所以不能只复核 cap.disclosed(2C 复审阻塞 1)。
      // 2F:仍是每条来源一次完整的 source.epoch(会话头+正文的归属核对与重读),只是改成有界滑动窗口并发。
      const sources=[...cap.sources],checked=await settledPool(sources,async([sid,row])=>{if(await source.epoch(sid)!==row.epoch)throw fail('source_changed');cap.assert();});
      const failed=checked.find(row=>row.status==='rejected');if(failed)throw failed.reason;if(checked.length!==sources.length)throw fail('source_changed');
      for(const check of cap.attachmentChecks)if(!await check(completeAttachmentCheck))throw fail('source_changed');
      cap.assert();for(const guard of cap.disclosures)guard();
    }
    const strings=(value,fn)=>typeof value==='string'?fn(value):Array.isArray(value)?value.map(row=>strings(row,fn)):value&&typeof value==='object'?Object.fromEntries(Object.entries(value).map(([key,row])=>[key,strings(row,fn)])):value;
    async function localDisplay(sid,value) {
      if(typeof value==='string')return privacy.displayText(sid,value);
      if(Array.isArray(value)){const out=[];for(const row of value)out.push(await localDisplay(sid,row));return out;}
      if(value&&typeof value==='object'){const out={};for(const [key,row]of Object.entries(value))out[key]=await localDisplay(sid,row);return out;}
      return value;
    }
    async function disclose(cap,sid,value,purpose) {
      cap.disclosed.add(sid);
      const binding={recipient:cap.grant.scopeId,purpose,sourceHash:hash(value)};
      if(cap.kind==='ui'){
        const prepared=await privacy.prepareLocalDisclosure(sid,()=>localDisplay(sid,value));cap.assert();cap.disclosures.push(prepared.assert);
        return prepared.value;
      }
      const prepared=await privacy.prepareMultiSourceDisclosure(privacy.foreignView(value),[sid,cap.grant.scopeId],binding);cap.assert();cap.disclosures.push(prepared.assert);return prepared.value;
    }
    function relatedMetadata(cap,sid,value){if(!cap.relatedMetadata)return value;const approved=cap.relatedMetadata.get(sid)||new Set(),out={...value,summary:approved.has('summary')?value.summary||'':''};if(out.brief)out.brief={...out.brief,gist:approved.has('brief.gist')?out.brief.gist||'':''};delete out.recentUserRequest;return out;}
    async function publicMetadata(sid) {
      // 150 S6:本 scope 已授权且 sequence 未变的会话不再重读会话头;披露前 final 对全部来源重读 epoch 的那一次权威复核照旧。
      const token=local.getStore(),cap=current(token);if(!assertAuthorized(sid,token,cap.access)&&!await authorize(sid,token,cap.access))throw fail('source_denied');
      const row=cap.sources.get(sid),raw=cap.kind==='ui'?row.metadata:privacy.foreignView(row.metadata);
      // The routing identifier is never reattached after projection. A protected
      // identifier that cannot be used by the old destination contract refuses.
      if(raw.id!==sid)throw fail('identifier_sensitive');
      const value=strings(await disclose(cap,sid,raw,'session-search:metadata'),host.redact);cap.assert();if(value.id!==sid)throw fail('identifier_projection');return relatedMetadata(cap,sid,value);
    }
    async function projection(input) {
      const token=local.getStore(),cap=current(token),sid=input.reference.sessionId;
      if(typeof input.sourceText!=='string')throw fail('source_denied');
      const metadata=await publicMetadata(sid),reference=clone(input.reference);delete reference.text;delete reference.contentRevision;delete reference.sourceRevision;delete reference.windowHash;delete reference.epoch;delete reference.revision;delete reference.identity;
      if(input.revalidate)cap.attachmentChecks.push(input.revalidate);
      let view;
      const prepared=await privacy.withPolicy(sid,async()=>{
        view=await privacy.projectSource(input.sourceText,true);
        let snippet;
        if(view){const sliced=privacy.sliceSource(view,reference.snippetStart,reference.snippetEnd);reference.snippetStart=sliced.start;reference.snippetEnd=sliced.end;snippet=sliced.text;}
        else{
          // OFF still keeps the existing unconditional credential filter. Filter
          // the complete source first; a clipped key fragment is never scanned
          // as if it were the full credential. Projected excerpt coordinates
          // are explicitly distinct from the unchanged original match tuple.
          const redacted=host.redact(input.sourceText);
          if(redacted===input.sourceText)snippet=redacted.slice(reference.snippetStart,reference.snippetEnd);
          else{const at=redacted.toLowerCase().indexOf(cap.query.toLowerCase());snippet=at<0?'«redacted»':redacted.slice(Math.max(0,at-60),Math.min(redacted.length,at+cap.query.length+120));delete reference.snippetStart;delete reference.snippetEnd;reference.snippetCoordinate='credential-redacted-text';}
        }
        const raw={reference:{...reference,session:metadata},snippet},binding={recipient:cap.grant.scopeId,purpose:'session-search:source',sourceHash:hash([reference,input.sourceText])};
        const value=await privacy.prepareDisclosure(raw,binding);privacy.assertDisclosure(value.receipt,binding);return value.value;
      });
      cap.assert();const disclosed=await disclose(cap,sid,prepared,'session-search:hit');cap.assert();
      disclosed.snippet=host.redact(disclosed.snippet);return disclosed;
    }
    const index=host.bindIndex({scope:async token=>current(token).access,authorize,refreshAuthorizedEpoch,assertAuthorized,assertAuthorizedSet,authorizedEpoch,authorizedEmpty,project:projection,restrictedCatalog:()=>{const cap=issued.get(local.getStore());return cap&&!cap.closed?(cap.exactSid?[cap.exactSid]:cap.restingCatalog??null):null;},
      assertScope:(token,access)=>{const cap=current(token);return cap.access.revision===access.revision&&cap.access.scopeId===access.scopeId;}});
    function assertIndexState(cap){if(!cap.indexState)return;const current=index.mutationState();if(cap.indexState.active||current.active||current.serial!==cap.indexState.serial)throw fail('index_changed');}
    async function metadata(check=()=>{},timeout=null) {const token=local.getStore(),cap=current(token),out=[];check();if(cap.threadSearch&&cap.metadataView)return clone(cap.metadataView);const ids=cap.exactSid?[cap.exactSid]:cap.searchCatalog??await host.catalog();
      // 2F:起点授权仍是每条来源一次 authorize(会话头权威读),改成有界滑动窗口;取错口径与修前逐批时相同。
      check();const batch=await settledPool(ids,async sid=>{check();return (cap.threadSearch&&assertAuthorized(sid,token,cap.access)||await authorize(sid,token,cap.access))?clone(cap.sources.get(sid).metadata):null;});
      {const failures=batch.filter(row=>row.status==='rejected');if(failures.length)throw (failures.find(row=>row.reason!==timeout&&row.reason?.code!=='privacy.disclosure_dirty')||failures.find(row=>row.reason!==timeout)||failures[0]).reason;
        if(batch.length!==ids.length)throw fail('source_changed');for(const row of batch)if(row.value)out.push(row.value);}
      cap.assert();check();if(cap.threadSearch)cap.metadataView=clone(out);return out;}
    async function searchOnce(query,limit,check,deadline,timeout,preview) {
      const token=local.getStore(),cap=current(token),q=String(query||'').trim();cap.query=q;cap.relatedMetadata=null;
      if(q.length>256)throw fail('query_invalid');
      if(q.length<2)return{ok:true,query:q,results:[],indexed:0,scope:scope(cap.config.sessionSearchIndexV1!==false),reason:'query_too_short'};
      check();const enabled=cap.config.sessionSearchIndexV1!==false,paused=cap.config.sessionSearchIndexPausedV1===true;
      const resumable=typeof index.resetPreparation==='function',early=enabled&&cap.threadSearch&&resumable;
      // 151 阶段 4A(150 S6/S7):线程搜索不再在请求里建索引 —— 只 kick 后台调度器,这一发只付词法(与已落盘向量)的成本。
      // 读租约(beginRead)从第一次 index.search 持到披露前出口复核之后:这段时间里后台不提交(不换 manifest、不清会话、
      // 不写向量),所以 revalidate/index_changed 不会因为后台进度把整发结果作废。请求自己驱动的 prepare 一律在租约外调用。
      const background=early&&typeof index.backgroundKick==='function';
      let lease=null;const acquire=async()=>{if(!lease&&typeof index.beginRead==='function')lease=await index.beginRead({priority:preview===true&&cap.threadSearch});},drop=()=>{const release=lease;lease=null;release?.();};
      // 3.1(左栏续搜 409):界面这一发的租约不在这里放,交给 scope,回包发出(或整发作废)后才放。emitUI 对附件命中还要再做一遍完整的
      // 出口复核(逐源重读 epoch),修前租约已放,后台趁这段 I/O 提交一批就让 emitUI 的 index_changed 把整发结果作废 —— 只因后台有进度。
      // 模型/观察两类调用方在 search 之后还有自己的处理,仍在这里放,行为不变。
      const handoff=value=>{if((cap.kind==='ui'||cap.kind==='model'&&cap.threadSearch)&&lease){cap.leases.push(lease);lease=null;}return value;};
      const preparationKey=cap.threadSearch?JSON.stringify([cap.kind,cap.access.scopeId,cap.filter]):cap.access.scopeId;
      const prepare=()=>{drop();return index.prepare(token,{check,timeout,incremental:true,threadSearch:cap.threadSearch,preparationKey,onPrepared:()=>{cap.preparedSessions++;}});};
      const lexicalPreview=preview&&cap.threadSearch;
      // 4A 复审 F5:关键词首屏(预览)不唤醒后台,首屏只付词法成本;续拉的非预览请求再唤醒。
      if(background&&!paused&&!lexicalPreview)index.backgroundKick();
      let progress=null;if(early&&!paused&&!lexicalPreview){if(background)progress={done:index.preparationComplete?.(preparationKey)===true};else progress=index.preparationComplete?.(preparationKey)?{done:true}:await prepare();}
      try{
      const metas=await metadata(check,timeout),terms=[...new Set(host.terms(q).filter(term=>!term.startsWith('#')))];
      const fieldsOf=meta=>[['title',meta.title],['summary',meta.summary],['brief.title',meta.brief?.title],['brief.gist',meta.brief?.gist],['cwd',meta.cwd]].filter(([,text])=>typeof text==='string'&&text.length);
      const metadataEntries=[],metadataIds=typeof SemanticRetrieval!=='undefined'?SemanticRetrieval.structuredIds(q):[],metadataPhrase=q.normalize('NFKC').toLowerCase();let metadataEntryTruncated=false;
      for(const meta of metas){check();const fields=fieldsOf(meta);if(!cap.method&&fields.some(([,text])=>{const norm=text.normalize('NFKC').toLowerCase();return norm.includes(metadataPhrase)||terms.length>0&&terms.every(term=>norm.includes(term));}))continue;for(const [field,text]of fields){const norm=text.normalize('NFKC').toLowerCase(),ids=cap.method?SemanticRetrieval.structuredIds(text):[];if(cap.method&&metadataIds.some(id=>!ids.includes(id)))continue;const eligible=cap.method?(metadataIds.length>0||norm.includes(metadataPhrase)||terms.some(term=>norm.includes(term))):terms.some(term=>norm.includes(term));if(!eligible)continue;const selected=cap.sources.get(meta.id);if(!selected)throw fail('source_changed');if(metadataEntries.length<256)metadataEntries.push({sid:meta.id,field,text,epoch:selected.epoch,sequence:selected.sequence});else metadataEntryTruncated=true;}}

      const verifyMetadata=async item=>{check();if(await authorize(item.sid,token,cap.access)!==true)throw fail('source_denied');check();const selected=cap.sources.get(item.sid),field=fieldsOf(selected.metadata).find(([name])=>name===item.field);if(selected.epoch!==item.epoch||selected.sequence!==item.sequence||field?.[1]!==item.text||await source.epoch(item.sid)!==item.epoch)throw fail('source_changed');check();return true;};
      let found={results:[],coverage:{phase:'disabled',sessions:metas.length,indexedSessions:0,pendingSessions:metas.length,complete:false,attachments:{unverifiedFullText:0},fullTextSampling:false}};
      const sessionPolicy=cap.method && !lexicalPreview && typeof SemanticWindowPolicy!=='undefined' ? SemanticWindowPolicy.sessionSearch : null;
      const poolLimit=sessionPolicy?Math.max(sessionPolicy.limit,limit||20):limit;
      let proofResult=null;
      if(enabled){
        cap.assert();
        // 关键词先回、语义后补(151 阶段 2):这一发还在增量建正文索引(progress.done===false)时,只交词法结果、语义标
        // deferred,预算全留给建索引;索引建完的下一发起才做语义打分。修前建索引期间每一发都再花约 1 s 编码。
        const incremental=early||!cap.exactSid&&metas.length>64&&resumable;if(!early&&incremental&&!paused&&!lexicalPreview)progress=await prepare();
        // 界面线程搜索(后台模式)请求内不编文档片段(deferDocumentEncoding):语义只用后台落盘的向量,外加编一次查询。
        const sessionReference=cap.kind==='ui' && !paused && !!sessionPolicy && sessionPolicy.hasSnippetConstraint(q);
        const searchOptions=extra=>({check,deadline,timeout,sessionReference,metadataEntries,metadataEntriesTruncated:metadataEntryTruncated,method:cap.method,semanticDisabled:cap.config.semanticRetrievalV1===false,verifyMetadata,...(background&&cap.kind==='ui'?{deferDocumentEncoding:true}:{}),...extra});
        await acquire();found=await index.search(q,token,poolLimit,searchOptions({semanticDeferred:!background&&progress?.done===false,lexicalOnly:lexicalPreview}));
        if(!lexicalPreview&&!paused&&found.coverage.pendingSessions&&found.coverage.phase!=='paused'){
          if(background){
            // 待建的那几条点名交给后台(外部改盘、刚写过的会话都在其中)。只剩 ≤16 条时等后台把它们建完再搜一次(修前每发至少
            // 建 16 条:小库与「刚聊过几句」照旧一发见全文,负载下也不因 1.5 s 不够而缺);界面大库首发不等,前端按进度续拉;
            // 模型工具大库时最多等 1.5 s。
            // 等待只是等,不在请求里建:截止到了后台照样把大会话建完(150 S7),不会像修前那样撞截止删掉已写的 shard。
            index.backgroundKick({result:found});
            const few=found.coverage.pendingSessions<=16;if(cap.kind!=='ui'||few){const before=index.mutationState(),until=few?deadline-1000:Math.min(Date.now()+1500,deadline-1000);drop();
              if(until>Date.now())await index.backgroundDrain({result:found,until,check});check();await acquire();
              const after=index.mutationState();if(after.serial!==before.serial||after.active)found=await index.search(q,token,poolLimit,searchOptions({}));}
          }
          else if(!incremental){drop();await index.prepare(token,{check,timeout,...(cap.exactSid?{single:true}:{})});check();await acquire();found=await index.search(q,token,poolLimit,searchOptions({}));}
          else if(progress?.done){index.resetPreparation(preparationKey);if(!cap.threadSearch||metas.length<=16){await prepare();check();await acquire();found=await index.search(q,token,poolLimit,searchOptions({}));}}
        }
        if(cap.lexicalOnly)cap.pending=index.pendingOf?.(found)||[];
        proofResult=found;if(paused)found={...found,coverage:{...found.coverage,phase:'paused'}};
      }
      const windowPolicy=!!cap.method,identifyPolicy=typeof SemanticRetrieval!=='undefined'?SemanticRetrieval.structuredIds:()=>[],requiredPolicyIds=identifyPolicy(q);if(windowPolicy){cap.relatedMetadata=new Map();for(const meta of metas){const approved=new Set(fieldsOf(meta).filter(([field,value])=>{const ids=identifyPolicy(value),norm=value.normalize('NFKC').toLowerCase();return !requiredPolicyIds.some(id=>!ids.includes(id))&&(requiredPolicyIds.length>0||norm.includes(metadataPhrase)||(terms.length>0&&terms.every(term=>norm.includes(term)))||index.metadataAdmission(proofResult,meta.id,field,token)===true);}).map(([field])=>field));cap.relatedMetadata.set(meta.id,approved);}}const results=new Map();let lexicalPartial=!!found.lexicalAdmission?.partial||metadataEntryTruncated;
      const fieldRanks=new Map();
      for(const hit of found.results){const meta=relatedMetadata(cap,hit.reference.session?.id,hit.reference.session);if(!meta||typeof meta.id!=='string')throw fail('projection_invalid');if(sessionPolicy && !results.has(meta.id))fieldRanks.set(meta.id,index.sessionFieldRank?.(proofResult,hit)??-Infinity);if(!results.has(meta.id))results.set(meta.id,{...meta,...(meta.brief?{briefTitle:meta.brief.title,briefGist:meta.brief.gist}:{}),snippet:hit.snippet,reference:windowPolicy?{...hit.reference,session:meta}:hit.reference,score:hit.score,rankScore:hit.rankScore,...(hit.matchMode?{matchMode:hit.matchMode}:{}),...(hit.semanticScore===undefined?{}:{semanticScore:hit.semanticScore})});}
      const ceiling=Math.min(50,Math.max(1,Math.floor(Number(limit)||20)));
      const identify=typeof SemanticRetrieval!=='undefined'&&typeof SemanticRetrieval.structuredIds==='function'?SemanticRetrieval.structuredIds:()=>[],requiredIds=identify(q);
      for(const meta of metas.slice().sort((a,b)=>String(b.updatedAt||'').localeCompare(String(a.updatedAt||'')))){check();const fields=[meta.title,meta.summary,meta.brief?.title,meta.brief?.gist,meta.cwd].filter(Boolean),text=fields.join('\n'),hay=text.normalize('NFKC').toLowerCase(),phrase=q.normalize('NFKC').toLowerCase(),entityField=requiredIds.length&&fields.some(field=>{const ids=identify(field);return requiredIds.every(id=>ids.includes(id));});if(requiredIds.length?!entityField:!hay.includes(phrase)&&terms.filter(term=>hay.includes(term)).length<Math.max(1,Math.ceil(terms.length/2)))continue;
        const exact=fields.some(field=>field.normalize('NFKC').toLowerCase().includes(phrase)),strong=!!entityField||exact||terms.length>0&&fields.some(field=>{const normalized=field.normalize('NFKC').toLowerCase();return terms.every(term=>normalized.includes(term));});let metadataMode='lexical';if(!strong){const matching=fieldsOf(meta).filter(([,value])=>{const norm=value.normalize('NFKC').toLowerCase();return terms.some(term=>norm.includes(term));}),decisions=matching.map(([field])=>typeof index.metadataAdmission==='function'?index.metadataAdmission(proofResult,meta.id,field,token):null);if(decisions.length&&decisions.every(value=>value===false))continue;if(!decisions.some(value=>value===true)){lexicalPartial=true;if(windowPolicy)continue;}else metadataMode='semantic';}const rankScore=found.ranking==='rrf-v1'?(exact?1+1/61:1/61):1;
        if(!results.has(meta.id)){const safe=await publicMetadata(meta.id),safeFields=[safe.title,safe.summary,safe.brief?.title,safe.brief?.gist,safe.cwd].filter(Boolean);let excerpt=requiredIds.length?safeFields.find(field=>{const ids=identify(field);return requiredIds.every(id=>ids.includes(id));}):safe.summary||safe.title||'';if(windowPolicy){const approved=fieldsOf(meta).filter(([field,value])=>{const ids=identify(value),normalized=value.normalize('NFKC').toLowerCase();if(requiredIds.some(id=>!ids.includes(id)))return false;return requiredIds.length>0||normalized.includes(phrase)||(terms.length>0&&terms.every(term=>normalized.includes(term)))||index.metadataAdmission(proofResult,meta.id,field,token)===true;}).map(([field])=>field);const selected=approved.map(field=>fieldsOf(safe).find(([name])=>name===field)).find(Boolean);if(!selected){lexicalPartial=true;continue;}excerpt=selected[1];}if(requiredIds.length&&!excerpt)continue;results.set(meta.id,{...safe,...(safe.brief?{briefTitle:safe.brief.title,briefGist:safe.brief.gist}:{}),snippet:host.redact(excerpt),score:1,rankScore,matchMode:metadataMode,...(requiredIds.length?{matchKind:'lexical-entity'}:{}),reference:null,...(windowPolicy?{matchKind:'metadata-context'}:{})});}
        else if(exact&&found.ranking==='rrf-v1'){const prior=results.get(meta.id);prior.rankScore=Math.max(prior.rankScore??0,rankScore);if(prior.matchMode==='semantic')prior.matchMode='both';}}
      let verified=null,indexState=null;if(enabled&&typeof index.revalidate==='function'){if(typeof index.mutationState==='function')indexState=index.mutationState();verified=await index.revalidate(proofResult,token,{check,timeout});check();}
      await final(cap,false);check();
      if(indexState){const current=index.mutationState();if(indexState.active||current.active||current.serial!==indexState.serial)verified={...verified,changed:Math.max(1,verified.changed||0)};}
      if(verified?.changed){const coverage={...found.coverage,phase:'pending',pendingSessions:Math.max(found.coverage.pendingSessions||0,verified.changed),complete:false};return handoff({ok:true,query:q,results:[],indexed:Math.max(0,(found.coverage.indexedSessions||0)-verified.changed),coverage,partial:true,reason:'index_changed',...(found.semantic?{semantic:{...found.semantic,coverage:'partial'}}:{}),scope:{...scope(enabled),fullText:false}});}
      if(indexState&&!cap.indexState)cap.indexState=indexState;
      let ordered=[...results.values()].sort((a,b)=>(b.rankScore??b.score)-(a.rankScore??a.score)||String(b.updatedAt||'').localeCompare(String(a.updatedAt||'')));
      if(sessionPolicy && found.semantic?.admission?.policyId?.startsWith(sessionPolicy.id) && found.semantic.coverage==='complete'){
        const accepts=sessionPolicy.accepts(q);
        ordered=ordered.slice(0,Math.max(ceiling,sessionPolicy.limit)).filter(hit=>accepts(hit.snippet||''))
          .sort((a,b)=>(fieldRanks.get(b.id)??-Infinity)-(fieldRanks.get(a.id)??-Infinity));
      }
      return handoff({ok:true,query:q,results:ordered.slice(0,ceiling),indexed:found.coverage.indexedSessions,coverage:found.coverage,lexicalAdmission:{partial:lexicalPartial,truncated:!!found.lexicalAdmission?.truncated},...(lexicalPreview?{lexicalPreview:true,partial:!found.coverage.complete||found.previewIncomplete===true}:{}),...(found.entity?{entity:found.entity}:{}),...(found.semantic?{semantic:found.semantic}:{}),scope:{...scope(enabled),fullText:enabled&&found.coverage.complete}});
      }finally{drop();}
    }
    async function search(query,limit,options={}){const cap=current(),timeout=Object.freeze(Object.assign(Error('session_search.deadline'),{code:'session_search.deadline'})),budget=Math.max(1,Math.min(30000,Number(host.searchBudgetMs)||(cap.threadSearch?15000:2500))),deadline=cap.startedAt+budget;
      const check=()=>{cap.assert();if(Date.now()>=deadline)throw timeout;};
      let preview=options.preview===true||cap.lexicalOnly===true;
      if(options.previewIfLarge===true&&cap.threadSearch&&cap.kind==='model'&&cap.config.sessionSearchIndexV1!==false){
        const key=hash([cap.access.scopeId,cap.filter,query]);
        if(!threadPreviews.has(key)&&!index.preparationComplete?.(JSON.stringify([cap.kind,cap.access.scopeId,cap.filter]))){
          cap.searchCatalog=cap.restingCatalog??await host.catalog();cap.assert();
          if(cap.searchCatalog.length>=64){
            preview=true;threadPreviews.set(key,true);
            if(threadPreviews.size>64)threadPreviews.delete(threadPreviews.keys().next().value);
          }
        }
      }
      for(let pass=0;pass<4;pass++){try{return await searchOnce(query,limit,check,deadline,timeout,preview);}catch(error){if(error===timeout){await final(cap);const enabled=cap.config.sessionSearchIndexV1!==false;return{ok:true,query:String(query||'').trim(),results:[],indexed:cap.threadSearch?null:0,partial:true,reason:'deadline',coverage:{phase:'timeout',sessions:cap.threadSearch?null:cap.sources.size,indexedSessions:cap.threadSearch?null:0,pendingSessions:cap.threadSearch?null:cap.sources.size,complete:false,attachments:{unverifiedFullText:cap.threadSearch?null:0},fullTextSampling:false,...(cap.threadSearch?{preparedThisRequest:cap.preparedSessions}:{})},semantic:{status:'timeout',coverage:'partial'},scope:scope(enabled)};}if(error?.code!=='privacy.disclosure_dirty'||pass===3)throw error;cap.disclosures.length=0;cap.attachmentChecks.length=0;await final(cap);check();}}}
    function scope(enabled=true) {return{fullText:false,messageText:enabled,mode:enabled?'message_shards':'metadata_only',sampling:false,coordinate:'utf16',maxQueryChars:256,
      coverageUnit:'committed-display-message-sources',note:enabled?'搜索已提交的消息和可验证的附件正文。附件提取范围见 coverage。':'正文搜索已关闭，仅搜索会话元数据。'};}
    async function finish(value) {const cap=current();for(let pass=0;pass<4;pass++){try{const prepared=await privacy.prepareMultiSourceDisclosure(privacy.foreignView(value),[...cap.disclosed,cap.grant.scopeId],{recipient:cap.grant.scopeId,purpose:'session-search:result',sourceHash:hash(value)});cap.disclosures.push(prepared.assert);await final(cap);return prepared.value;}catch(error){if(error.code!=='privacy.disclosure_dirty'||pass===3)throw error;cap.disclosures.length=0;await final(cap);}}}
    async function emitUI(value,emit) {
      const cap=current();
      if(cap.kind!=='ui'||typeof emit!=='function')throw fail('destination_invalid');
      if(cap.attachmentChecks.length)await final(cap);
      cap.assert();for(const guard of cap.disclosures)guard();
      assertIndexState(cap);
      cap.emitted=true;const result=emit(value);
      if(result&&typeof result.then==='function')throw fail('sink_invalid');
      return result;
    }
    return Object.freeze({withUI:(req,res,filter,work,limits)=>enter('ui',config=>host.uiAuthority(req,res,config),filter,work,null,true,limits),
      searchTotals:()=>current().totals||null,pendingThreads:()=>current().pending||[],
      // Does this conversation belong to the library that was asked? Only yes or no leaves here.
      threadCounts:async(sid,filter)=>{const row=await source.inspect(sid).catch(async error=>{if(/\.deleted$/.test(String(error?.code)))return null;const head=await host.glimpse?.(sid).catch(error=>error?.code==='ENOENT'?null:undefined);return head&&{head};});if(row===undefined)return true;return !!row&&row.head.kind!=='steward'&&row.head.rawKind!=='steward'&&(!filter||host.projectKey(host.metadata(row.head).cwd)===filter);},
      // 只在后台建索引的宿主上分批：请求自己建索引的路径会拿目录清理已删会话，不能给它一份不全的目录。
      restingThreads:async()=>{if(typeof host.active!=='function'||typeof index.backgroundKick!=='function'||typeof index.resetPreparation!=='function')return null;const all=await host.catalog(),active=all.filter(sid=>host.active(sid));return{active,resting:all.filter(sid=>!active.includes(sid))};},
      withModel:(ctx,tool,filter,work,limits)=>enter('model',config=>host.modelAuthority(ctx,tool,config),filter,work,null,tool!=='observation_recall',limits),withObservation:(ctx,work)=>{if(!ctx?.session?.id||!observationMainReadAllowed(ctx))throw fail('model_scope_required');return enter('observation',config=>host.modelAuthority(ctx,'observation_recall',config),null,work,ctx.session.id);},search,metadata,publicMetadata,usesSourceBoundMethod:()=>!!current().method,searchEvidenceActive:()=>!!current().relatedMetadata,finish,emitUI,scope,
      semanticDisabled:()=>index.backgroundKick(),
      retireSession:id=>index.invalidate(id,true)});
  }
  return Object.freeze({create});
})(require('node:crypto'),require('node:async_hooks').AsyncLocalStorage);

// Lazy composition: module load does not bind, backfill or enable an index.
let sessionFullTextConsumers=null;
function getSessionFullTextConsumers() {
  if(sessionFullTextConsumers)return sessionFullTextConsumers;
  const deny=suffix=>{throw Object.assign(Error('session_search.'+suffix),{code:'session_search.'+suffix,apiCode:'session_search.'+suffix,statusCode:409});};
  const modelAuthority=async(ctx,tool,config)=>{
    if(!ctx?.session||safeSessionId(ctx.session.id)!==ctx.session.id||ctx.sessionId&&ctx.sessionId!==ctx.session.id||!['threads_search','steward_threads_search','observation_recall'].includes(tool)||tool==='observation_recall'&&!observationMainReadAllowed(ctx))deny('model_scope_required');
    const session=ctx.session,id=session.id,kind=session.kind,turn=ctx.turnSeq??session.turnSeq,settler=turnSettlers.get(id),actor=ctx.externalActor;
    if(tool==='steward_threads_search'&&(kind!=='steward'||config.stewardEnabledV1!==true))deny('model_scope_required');
    if(nativeToolTier(tool)!=='read'||nativeToolDisabledByPolicy(tool,config,sessionDesktopToolsOf(session))||nativeToolGate(resolvePermissionMode({session,config}),'read',tool,{})!=='allow')deny('tool_denied');
    if(actor)await ExternalBotHooks.validateActor(actor);const actorSignal=actor?ExternalBotHooks.actorSignal(actor):null;
    if(actor&&!actorSignal)deny('model_scope_required');
    const assert=()=>{if(ctx.session!==session||session.id!==id||session.kind!==kind||(ctx.turnSeq??session.turnSeq)!==turn||ctx.signal?.aborted||turnSettlers.get(id)!==settler||actor&&(ExternalBotHooks.actorSignal(actor)!==actorSignal||actorSignal.aborted)||tool==='observation_recall'&&!observationMainReadAllowed(ctx))deny('destination_changed');if(InternalMcpHooks.isContext(ctx))InternalMcpHooks.assertTool(ctx,tool);};
    return{scopeId:id,assert,revalidate:async()=>{assert();if(actor)await ExternalBotHooks.validateActor(actor);assert();}};
  };
  const uiAuthority=async(req,res)=>{if(!tokenOk(req)||!originOk(req))deny('user_scope_required');const token=RUNTIME.token;let closed=false;
    const close=()=>{if(!res.writableEnded)closed=true;},abort=()=>{closed=true;};res.on('close',close);req.on('aborted',abort);
    const assert=()=>{if(closed||req.aborted||res.destroyed||req.socket?.destroyed||RUNTIME.token!==token||!tokenOk(req)||!originOk(req))deny('destination_changed');};
    return{scopeId:'user-session-search',assert,revalidate:async()=>assert(),close(){res.removeListener('close',close);req.removeListener('aborted',abort);}};
  };
  sessionFullTextConsumers=SessionFullTextConsumers.create({active:id=>turnSettlers.has(id)||sessionWriteChains.has(id)||sessionFullTextHeadWrites.has(id),readConfig,configGeneration:()=>configReadGeneration,uiAuthority,modelAuthority,
    source:createSessionFullTextSource,sourceSerial:typeof sessionFullTextSourceSerial==='function'?sessionFullTextSourceSerial:undefined,metadata:head=>sessionMeta(head,null,{committedOnly:true}),projectKey:cwd=>cwd?'project:'+projectKeyForCwd(cwd):'',
    // The head of a conversation that is being written right now: enough to tell whose it is, never shown.
    glimpse:async id=>JSON.parse(await readSessionHeadText(id)),terms:retrievalTerms,redact,privacy:PrivacyGateway,
    catalog:async()=>{const entries=await fsp.readdir(paths.sessions,{withFileTypes:true}),ids=[];const seen=new Set();for(const entry of entries){const match=/^([A-Za-z0-9_-]{1,64})\.json$/i.exec(entry.name);if(!match||safeSessionId(match[1])!==match[1])continue;const key=process.platform==='win32'?match[1].toLowerCase():match[1];if(!entry.isFile()||entry.isSymbolicLink()||seen.has(key))deny('catalog_invalid');seen.add(key);ids.push(match[1]);}return ids.sort();},bindIndex:disclosure=>SessionFullTextHooks.bindSessions(disclosure)});
  return sessionFullTextConsumers;
}
// A search reads every conversation and refuses when one of them changes meanwhile, so that no stale text gets out. With
// several conversations at work that is the rule and not the exception. The second way round: ask small groups of resting
// conversations which of them may match, a scope and a short moment each, then make the real search, with all its checks,
// over those few alone. What the others write no longer matters to it. Every conversation that was not searched is counted.
const SEARCH_GROUP = 64, SEARCH_FINALISTS = 50, SEARCH_FRESH = 14, SEARCH_PAUSES_MS = [60, 120, 250, 500, 1000], SEARCH_TOTAL_MS = 45000;
// open(limits, work) runs work in one scope. own: the conversation that asks. filter: the project that the interface chose.
async function searchSettledThreads(open, work, query, { signal, own = '', filter = null } = {}) {
  const started = Date.now(), owner = turnSettlers.get(own), late = () => Date.now() - started > SEARCH_TOTAL_MS;
  const stopped = () => signal?.aborted || turnSettlers.get(own) !== owner;
  const failure = code => Object.assign(new Error(code), { code });
  const restarts = error => /^session_(search|fulltext_source)\.(source_changed|index_changed|busy|deleted)$/.test(String(error?.code)) && !stopped();
  const again = async (limits, run) => {
    for (let attempt = 0;; attempt++) {
      if (stopped()) throw failure('session_search.destination_changed');
      try { const given = await limits(); return { given, value: await open(given, run) }; }
      catch (error) {
        if (!restarts(error)) throw error;
        logEvent({ kind: 'session_search_restart', code: error.code, attempt });
        if (attempt >= SEARCH_PAUSES_MS.length || late()) return null;
        await new Promise(resolve => setTimeout(resolve, SEARCH_PAUSES_MS[attempt]));
      }
    }
  };
  try { return await open(null, work); } catch (error) { if (!restarts(error)) throw error; }
  const library = await SessionFullTextHooks.restingThreads();
  let found;
  if (!library) found = await again(() => null, work);   // an index that is built inside the request needs the whole library
  else {
    const left = new Set(library.active), hits = new Map(), waiting = new Set(), judged = new Map();
    const totals = { sessions: 0, indexed: 0, pending: 0, omitted: false, skipped: 0 };
    const resting = async ids => { const now = new Set((await SessionFullTextHooks.restingThreads()).resting); return ids.filter(id => now.has(id)); };
    for (let n = 0; n < library.resting.length; n += SEARCH_GROUP) {
      const group = library.resting.slice(n, n + SEARCH_GROUP);
      const part = late() ? null : await again(async () => ({ ids: await resting(group), lexicalOnly: true }), async () => {
        const value = await SessionFullTextHooks.search(query, 50);
        if (value.reason === 'index_changed') throw failure('session_search.index_changed');
        return { ...value, waiting: SessionFullTextHooks.pendingThreads() };
      });
      const searched = new Set(part && part.value.reason !== 'deadline' ? part.given.ids : []);
      for (const id of group) if (!searched.has(id)) left.add(id);
      if (!searched.size) continue;
      const { results, coverage, waiting: unread, lexicalAdmission, partial } = part.value;
      totals.sessions += coverage?.sessions || 0; totals.indexed += coverage?.indexedSessions || 0;
      if (results.length >= 50 || lexicalAdmission?.truncated || partial && coverage?.complete) totals.omitted = true;
      for (const row of results) hits.set(row.id, row);
      for (const id of unread) waiting.add(id);
    }
    const ranked = [...hits.values()].sort((x, y) => (y.score || 0) - (x.score || 0) || String(y.updatedAt || '').localeCompare(String(x.updatedAt || ''))).map(row => row.id);
    const top = ranked.slice(0, SEARCH_FINALISTS);
    if (ranked.length > top.length) totals.omitted = true;
    // Text written a moment ago is not in the index yet: the newest of those go along, and the real search has them indexed.
    const finalists = [...top, ...await SessionFullTextHooks.newestThreads([...waiting].filter(id => !hits.has(id)), SEARCH_FRESH)];
    const named = finalists.filter(id => waiting.has(id)).length;
    totals.pending = waiting.size - named; totals.indexed += named;
    found = await again(async () => {
      const ids = await resting(finalists), now = new Set(ids), out = [...new Set([...left, ...finalists.filter(id => !now.has(id))])].filter(id => id !== own);
      const unjudged = out.filter(id => !judged.has(id));
      for (let n = 0; n < unjudged.length && !late() && !stopped(); n += 16) {
        await Promise.all(unjudged.slice(n, n + 16).map(async id => judged.set(id, await SessionFullTextHooks.threadCounts(id, filter))));
      }
      if (stopped()) throw failure('session_search.destination_changed');
      // Out of time: those that nobody looked at may belong elsewhere, so the number is only a rough one.
      return { ids, totals: { ...totals, skipped: out.filter(id => judged.get(id) !== false).length, rough: out.some(id => !judged.has(id)) } };
    }, work);
  }
  return found ? found.value : { ok: false, code: 'threads_search.busy', retryable: true,
    error: '其他聊天正在写入，这次没能搜完，不能据此说没有结果。请先做别的步骤，稍后用同样的关键词再搜一次。' };
}
// Said inside the scope: the numbers of the whole library, not those of the few that the last step looked at.
async function withSearchTotals(work) {
  const found = await work(), totals = SessionFullTextHooks.searchTotals?.();
  if (!totals || !found?.ok) return found;
  const notes = {
    ...(totals.skipped ? { skippedActive: totals.skipped, skippedNote: (totals.rough ? '大约 ' : '') + totals.skipped + ' 条聊天正在运行或刚改过，没有搜。要找的内容若在其中，稍后再搜。' } : {}),
    ...(totals.omitted ? { omittedNote: '命中很多，只核对了最相关的几十条。用更具体的词可以看到其余的。' } : {}) };
  // With the index off only titles and summaries were compared: there is nothing indexed to count.
  if (found.degraded === 'index_disabled' || found.scope?.messageText === false) return { ...found,
    ...(found.coverage ? { coverage: { ...found.coverage, sessions: totals.sessions, complete: false } } : {}), ...(totals.skipped || totals.omitted ? { partial: true } : {}), ...notes };
  if (found.reason) return { ...found, partial: true, ...notes };
  const left = found.coverage?.pendingSessions || 0, pending = totals.pending + left, indexed = Math.max(0, totals.indexed - left);
  // Only conversations that share a word with the query came this far, so a match by meaning alone may be missing.
  const meaning = found.semantic && !['disabled', 'unavailable'].includes(found.semantic.status);
  const complete = !pending && !totals.skipped && !totals.omitted;
  return { ...found, indexed, coverage: { ...found.coverage, sessions: totals.sessions, indexedSessions: indexed, pendingSessions: pending, complete },
    ...(meaning ? { semantic: { ...found.semantic, coverage: 'partial' } } : {}), ...(meaning || !complete ? { partial: true } : {}), ...notes };
}

Object.assign(SessionFullTextHooks,{
  settled:searchSettledThreads,withSearchTotals,
  searchTotals:()=>getSessionFullTextConsumers().searchTotals(),pendingThreads:()=>getSessionFullTextConsumers().pendingThreads(),
  restingThreads:()=>getSessionFullTextConsumers().restingThreads(),threadCounts:(sid,filter)=>getSessionFullTextConsumers().threadCounts(sid,filter),
  newestThreads:async(ids,count)=>{const dated=await Promise.all(ids.map(async sid=>({sid,at:await fsp.stat(path.join(paths.sessions,sid+'.json')).then(stat=>stat.mtimeMs,()=>0)})));return dated.sort((x,y)=>y.at-x.at).slice(0,count).map(row=>row.sid);},
  semanticDisabled:()=>getSessionFullTextConsumers().semanticDisabled(),
  withUI:(req,res,filter,work,limits)=>getSessionFullTextConsumers().withUI(req,res,filter,work,limits),
  withModel:(ctx,tool,filter,work,limits)=>getSessionFullTextConsumers().withModel(ctx,tool,filter,work,limits),
  withObservation:(ctx,work)=>getSessionFullTextConsumers().withObservation(ctx,work),
  search:(query,limit,options)=>getSessionFullTextConsumers().search(query,limit,options),metadata:()=>getSessionFullTextConsumers().metadata(),
  retireSession:id=>getSessionFullTextConsumers().retireSession(id),
  publicMetadata:id=>getSessionFullTextConsumers().publicMetadata(id),usesSourceBoundMethod:()=>getSessionFullTextConsumers().usesSourceBoundMethod(),searchEvidenceActive:()=>getSessionFullTextConsumers().searchEvidenceActive(),finish:value=>getSessionFullTextConsumers().finish(value),
  emitUI:(value,emit)=>getSessionFullTextConsumers().emitUI(value,emit),scope:enabled=>getSessionFullTextConsumers().scope(enabled),
});
