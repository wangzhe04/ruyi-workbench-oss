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
    const local=new AsyncLocalStorage(),issued=new WeakMap(),threadPreviews=new Map(),hinted=new Map();
    const required=['readConfig','configGeneration','uiAuthority','modelAuthority','source','catalog','metadata','projectKey','redact','bindIndex'];
    if(required.some(name=>typeof host?.[name]!=='function')||!host.privacy)throw fail('host_invalid');
    const source=host.source(),privacy=host.privacy,sourceSerial=typeof host.sourceSerial==='function'?host.sourceSerial:null;
    if(['epoch','scan','sequence','inspect'].some(name=>typeof source[name]!=='function'))throw fail('source_unavailable');
    function current(token=local.getStore()) {const cap=issued.get(token);if(!cap||cap.closed)throw fail('scope_required');cap.assert();return cap;}
    function projectFilter(value) {if(value===undefined||value===null||value==='')return null;if(typeof value!=='string'||!/^project:[a-f0-9]{16}$/.test(value))throw fail('project_invalid');return value;}
    async function enter(kind,authority,filter,work,exactSid=null,threadSearch=false,limits=null) {
      const startedAt=Date.now(),selectedFilter=projectFilter(filter),policy=privacy.disclosurePolicyGuard(),generation=host.configGeneration(),config=await host.readConfig();policy();
      if(host.configGeneration()!==generation)throw fail('destination_changed');const grant=await authority(config);policy();
      if(!grant||typeof grant.assert!=='function'||typeof grant.revalidate!=='function'||typeof grant.scopeId!=='string')throw fail('destination_invalid');
      if(exactSid&&grant.scopeId!==exactSid)throw fail('destination_changed');
      const token=Object.freeze({}),cap={kind,config,generation,grant,startedAt,headEvidence:null,filter:selectedFilter,exactSid,sources:new Map(),disclosed:new Set(),disclosures:[],attachmentChecks:[],indexState:null,leases:[],closed:false,emitted:false};
      cap.threadSearch=threadSearch;cap.preparedSessions=0;
      cap.access=Object.freeze({scopeId:grant.scopeId,revision:hash([c.randomBytes(24).toString('hex'),generation,cap.filter])});
      // 150 号文 S6:逐源比对 sequence 原来是 O(N),又被乘进逐行/逐 shard 的 check。来源宿主给了进程内写计数器
      // (sourceSerial:任何会话的写序号/头写/删除墓碑/权限与桌面覆盖表变动都推它)时,计数器没动就只比对本 scope 新授权、
      // 还没比过的那几条;动了才整表逐源比对。没有计数器的宿主(单文件 vm 夹具)照旧每次整表比对。
      cap.checkedSerial=null;cap.unchecked=new Set();
      const compareSources=ids=>{for(const sid of ids){const row=cap.sources.get(sid);if(row&&source.sequence(sid)!==row.sequence)throw Object.assign(fail('source_changed'),{sid});}};
      cap.assert=()=>{if(cap.closed||local.getStore()!==token||host.configGeneration()!==generation)throw fail('destination_changed');policy();grant.assert();
        const serial=sourceSerial?sourceSerial():null;
        if(serial===null||serial!==cap.checkedSerial){compareSources(cap.sources.keys());cap.unchecked.clear();cap.checkedSerial=serial;}
        else if(cap.unchecked.size){compareSources(cap.unchecked);cap.unchecked.clear();}};
      // 有别的聊天正在写时，整库核对等不到安静的一刻；调用方分批重来时只给出要搜的那几条(见 searchSettledThreads)。
      if(limits){cap.threadSearch=true;cap.searchCatalog=cap.restingCatalog=limits.ids;cap.lexicalOnly=limits.lexicalOnly===true;cap.totals=limits.totals||null;}
      issued.set(token,cap);
      return local.run(token,async()=>{try{cap.assert();const value=await(kind==='model'||kind==='observation'?privacy.withPolicy(grant.scopeId,work):work());if(!cap.emitted){if(cap.proved===amount(cap))stillApproved(cap);else await final(cap);assertIndexState(cap);}return value;}finally{for(const release of cap.leases.splice(0))release();cap.closed=true;cap.sources.clear();cap.unchecked.clear();cap.disclosed.clear();cap.disclosures.length=0;cap.attachmentChecks.length=0;grant.close?.();}});
    }
    // Several askers who open their scopes at the same time read the head of a conversation once. What each of them may see of
    // it is decided below, for him alone. And before his answer leaves, each reads all of his sources again himself (final).
    const headsInHand=new Map();
    function headOf(sid) {
      const serial=sourceSerial?sourceSerial():null,open=headsInHand.get(sid);
      if(open&&serial!==null&&open.serial===serial)return open.read;
      const mine={serial,read:source.inspect(sid)},done=()=>{if(headsInHand.get(sid)===mine)headsInHand.delete(sid);};
      headsInHand.set(sid,mine);mine.read.then(done,done);return mine.read;
    }
    async function refreshAuthorizedEpoch(sid,token,access) {
      const cap=current(token);if(access.revision!==cap.access.revision||access.scopeId!==cap.access.scopeId)throw fail('scope_changed');
      if(cap.exactSid&&sid!==cap.exactSid)return null;
      await cap.grant.revalidate();cap.assert();
      // A conversation that cannot be read (an empty or a cut head, a file that is held) is left out and counted: it is no reason to find nothing in
      // all the others. Asked for alone, it is told as before.
      const selected=await headOf(sid).catch(error=>{if(cap.exactSid||!/^(?:session_fulltext_source\.(?:source_invalid|session_owner_required|owner_alias|capacity)|EBUSY|EPERM|EACCES)$/.test(String(error?.code)))throw error;(cap.unreadable||=new Set()).add(sid);return null;});cap.assert();
      if(!selected||selected.head.kind==='steward'||selected.head.rawKind==='steward')return null;
      const metadata=host.metadata(selected.head),project=host.projectKey(metadata.cwd);
      if(cap.filter&&project!==cap.filter)return null;
      const prior=cap.sources.get(sid);if(prior&&(prior.epoch!==selected.epoch||prior.sequence!==selected.sequence))throw fail('source_changed');
      cap.sources.set(sid,{...selected,metadata});cap.unchecked.add(sid);return selected.epoch;
    }
    async function authorize(sid,token,access){return await refreshAuthorizedEpoch(sid,token,access)!==null;}
    // A candidate that is not shown is not a source of this answer: what happens to it later does not matter. Often it leaves
    // because it has just changed, so the sources are not compared here. false: it already stands in the answer.
    function passOver(sid,token){const cap=issued.get(token);if(!cap||cap.closed||cap.shownBefore?.has(sid))return false;cap.sources.delete(sid);cap.unchecked.delete(sid);return true;}
    function headTextsInScope(sid,token,access){return assertAuthorized(sid,token,access)?SessionPassages.headTexts(current(token).sources.get(sid).metadata):[];}
    function authorizedInScope(sid,cap,access) {const row=cap.sources.get(sid);return (!cap.exactSid||sid===cap.exactSid)&&access.revision===cap.access.revision&&!!row&&(!cap.filter||host.projectKey(row.metadata.cwd)===cap.filter)&&source.sequence(sid)===row.sequence;}
    function assertAuthorized(sid,token,access){return authorizedInScope(sid,current(token),access);}
    function authorizedEpoch(sid,token,access) {if(!assertAuthorized(sid,token,access))return null;return current(token).sources.get(sid).epoch;}
    function authorizedEmpty(sid,token,access) {return assertAuthorized(sid,token,access)&&current(token).sources.get(sid).head.messageCount===0;}
    // Askers who come to their end at the same time share this last look as well. But a reading counts for an asker only if it
    // began after his own last look did: he never gets to hear anything older than what he would have read himself.
    const looks=new Map();let looked=0;
    function lookAt(sid,since) {
      const open=looks.get(sid);if(open&&open.at>since)return open.read;
      const mine={at:++looked,read:source.epoch(sid)},done=()=>{if(looks.get(sid)===mine)looks.delete(sid);};
      looks.set(sid,mine);mine.read.then(done,done);return mine.read;
    }
    async function final(cap) {
      cap.assert();await cap.grant.revalidate();cap.assert();
      // 披露前的权威复核对本 scope 授权过的【每一条】来源重读 epoch:元数据(标题、相关线程、存在与否)可以不经
      // disclose 就进到输出(13k 的 relatedThreads 取自 metadata()),所以不能只复核 cap.disclosed(2C 复审阻塞 1)。
      // 2F:仍是每条来源一次完整的 source.epoch(会话头+正文的归属核对与重读),只是改成有界滑动窗口并发。
      const sources=[...cap.sources],left=new Map(sources),since=looked;
      const next=()=>{let sid=left.keys().next().value;for(const [id,look]of looks)if(look.at>since&&left.has(id))sid=id;const row=left.get(sid);left.delete(sid);return [sid,row];};
      const checked=await settledPool(sources,async()=>{const [sid,row]=next();if(await lookAt(sid,since)!==row.epoch)throw fail('source_changed');cap.assert();});
      const failed=checked.find(row=>row.status==='rejected');if(failed)throw failed.reason;if(checked.length!==sources.length)throw fail('source_changed');
      for(const check of cap.attachmentChecks)if(!await check())throw fail('source_changed');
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
    // A summary goes out with a row only if the words stand in it: next to a hit it would read like a second one.
    function relatedMetadata(cap,sid,value){if(!cap.headEvidence)return value;const approved=cap.headEvidence.get(sid)||new Set(),out={...value,summary:approved.has('summary')?value.summary||'':''};if(out.brief)out.brief={...out.brief,gist:approved.has('brief.gist')?out.brief.gist||'':''};if(!approved.has('request'))delete out.recentUserRequest;return out;}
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
          else{// 猜出来的一段没有问句的字可找:那一段自己还原样在才给,给不出就不列这一条。
            const guess=reference.matchKind==='semantic',sought=guess?input.sourceText.slice(input.start,input.end):cap.query,at=redacted.toLowerCase().indexOf(sought.toLowerCase());if(guess&&at<0)throw fail('source_denied');snippet=at<0?'«redacted»':redacted.slice(Math.max(0,at-60),Math.min(redacted.length,at+sought.length+120));delete reference.snippetStart;delete reference.snippetEnd;reference.snippetCoordinate='credential-redacted-text';}
        }
        const raw={reference:{...reference,session:metadata},snippet},binding={recipient:cap.grant.scopeId,purpose:'session-search:source',sourceHash:hash([reference,input.sourceText])};
        const value=await privacy.prepareDisclosure(raw,binding);privacy.assertDisclosure(value.receipt,binding);return value.value;
      });
      cap.assert();const disclosed=await disclose(cap,sid,prepared,'session-search:hit');cap.assert();
      disclosed.snippet=host.redact(disclosed.snippet);return disclosed;
    }
    const index=host.bindIndex({scope:async token=>current(token).access,authorize,assertAuthorized,authorizedEpoch,authorizedEmpty,headTextsInScope,passOver,project:projection,restrictedCatalog:()=>{const cap=issued.get(local.getStore());return cap&&!cap.closed?(cap.exactSid?[cap.exactSid]:cap.restingCatalog??null):null;},
      assertScope:(token,access)=>{const cap=current(token);return cap.access.revision===access.revision&&cap.access.scopeId===access.scopeId;}});
    function assertIndexState(cap){if(!cap.indexState)return;const current=index.mutationState();if(cap.indexState.active||current.active||current.serial!==cap.indexState.serial)throw fail('index_changed');}
    async function metadata(check=()=>{},timeout=null) {const token=local.getStore(),cap=current(token),out=[];check();if(cap.threadSearch&&cap.metadataView)return clone(cap.metadataView);const ids=cap.exactSid?[cap.exactSid]:cap.searchCatalog??await host.catalog();
      // 2F:起点授权仍是每条来源一次 authorize(会话头权威读),改成有界滑动窗口;取错口径与修前逐批时相同。
      check();const batch=await settledPool(ids,async sid=>{check();return (cap.threadSearch&&assertAuthorized(sid,token,cap.access)||await authorize(sid,token,cap.access))?clone(cap.sources.get(sid).metadata):null;});
      {const failures=batch.filter(row=>row.status==='rejected');if(failures.length)throw (failures.find(row=>row.reason!==timeout&&row.reason?.code!=='privacy.disclosure_dirty')||failures.find(row=>row.reason!==timeout)||failures[0]).reason;
        if(batch.length!==ids.length)throw fail('source_changed');for(const row of batch)if(row.value)out.push(row.value);}
      cap.assert();check();if(cap.threadSearch)cap.metadataView=clone(out);return out;}
    // Without the index nobody reads the messages: then the latest request, which the head keeps, is searched as well.
    const headFields=(meta,unread=false)=>[['title',meta.title],['brief.title',meta.brief?.title],['summary',meta.summary],['brief.gist',meta.brief?.gist],...(unread?[['request',meta.recentUserRequest?.text]]:[]),['cwd',meta.cwd]].filter(([,text])=>typeof text==='string'&&text.length);
    // Name, summary and folder of a conversation count as one message. place orders the group: the phrase in its name (-1),
    // the phrase (0), all words (1), and last what was found only because of the folder it works in (2).
    function headMatch(asked,meta,unread) {
      const fields=headFields(meta,unread).map(([name,text])=>{const folded=SearchWords.fold(text);return{name,phrase:SearchWords.phraseAt(asked,folded),found:SearchWords.foundIn(asked,folded)};});
      const tierIn=list=>SearchWords.tierOf(asked,list.map(field=>field.phrase).filter(Boolean).sort((a,b)=>a.inside-b.inside)[0],new Set(list.flatMap(field=>[...field.found])));
      const own=fields.filter(field=>field.name!=='cwd'),tier=tierIn(own),all=tierIn(fields),literal=all===0||all===1;
      // What goes out with the row: the fields that hold all of it, and only if there is none, those that hold a part.
      const holding=fields.filter(field=>field.phrase||asked.words.length&&field.found.size===asked.words.length),shown=(holding.length?holding:fields.filter(field=>field.found.size)).sort((a,b)=>!!b.phrase-!!a.phrase||b.found.size-a.found.size).map(field=>field.name);
      // For a question about a code: how many of the words are there, and is the conversation named after the code?
      const codes=asked.words.filter(word=>word.code),named=codes.length>0&&codes.every(word=>fields.some(field=>/title$/.test(field.name)&&field.found.has(word)));
      return{literal,some:all===2,words:new Set(fields.flatMap(field=>[...field.found])).size,named,place:!literal?3:tier===0?own.some(field=>field.phrase?.inside===false&&/title$/.test(field.name))?-1:0:tier===1?1:2,shown};
    }
    // Where a search goes on that ran out of time. A number would not do: meanwhile conversations move to the top, come and go.
    // So it names the first one that was not reached (time and id), and the newest time that was known at the beginning:
    // whatever was written after that is searched last, because it may have moved out of the part that was still to come.
    const writtenAt=meta=>/^[0-9TZ:.+-]{1,40}$/.test(meta.updatedAt||'')?meta.updatedAt:'';
    const newestFirst=(a,b)=>{const x=writtenAt(a),y=writtenAt(b);return x!==y?(x<y?1:-1):a.id<b.id?-1:1;};
    function partFrom(metas,place) {
      const known=/^([0-9TZ:.+-]{0,40})~([A-Za-z0-9_-]{0,64})~([0-9TZ:.+-]{0,40})$/.exec(String(place||''));
      if(!known)return{order:metas,moved:new Set(),after:meta=>[writtenAt(meta),meta.id,metas.length?writtenAt(metas[0]):''].join('~')};
      const [,at,id,newest]=known,rest=id?metas.filter(meta=>writtenAt(meta)<at||writtenAt(meta)===at&&meta.id>=id):[],later=metas.filter(meta=>writtenAt(meta)>newest).reverse(),moved=new Set(later.map(meta=>meta.id));
      return{order:[...rest,...later],moved,after:meta=>moved.has(meta.id)?['','',[newest,...later.map(writtenAt)].filter(time=>time<writtenAt(meta)).at(-1)].join('~'):[writtenAt(meta),meta.id,newest].join('~')};
    }
    // Several searches whose answers go out together, at the end of this scope (a question, and if it finds little, its words).
    // The index is read once for all of them, and all sources are read again once, after the last search and not after each.
    // work(one) asks through one(name, search). Every answer keeps what was approved for it alone, as if it had been asked for in a
    // scope of its own. If the protection of a source changed before the end, the answers with that source are made anew, the others
    // stay. That is the rule when several askers come across a private value for the first time; so they get a moment.
    async function several(queries,work) {
      const cap=current(),parts=new Map(),pauses=[0,60,120,250,500];cap.together=queries;
      const holds=part=>{try{for(const guard of part.disclosures)guard();return true;}catch(error){if(error?.code!=='privacy.disclosure_dirty')throw error;return false;}};
      const one=async(name,search)=>{
        const kept=parts.get(name);if(kept&&holds(kept))return kept.value;
        const part={disclosures:[],attachmentChecks:[]};Object.assign(cap,part,{disclosed:new Set()});
        part.value=await search();parts.set(name,part);return part.value;
      };
      for(let pass=0;;pass++){
        try{
          const value=await work(one),all=[...parts.values()];
          cap.disclosures=all.flatMap(part=>part.disclosures);cap.attachmentChecks=all.flatMap(part=>part.attachmentChecks);
          await final(cap);cap.proved=amount(cap);return value;
        }catch(error){if(error?.code!=='privacy.disclosure_dirty'||pass===pauses.length)throw error;}
        if(typeof setTimeout==='function')await new Promise(resolve=>setTimeout(resolve,pauses[pass]));
        cap.assert();
      }
    }
    // How much there was to prove: what comes after it is not proved.
    const amount=cap=>[cap.sources.size,cap.disclosures.length,cap.attachmentChecks.length].join();
    // Before an answer is handed on. Among several, the sources are read again at the end; until then: is what was approved still approved?
    function stillApproved(cap){cap.assert();for(const guard of cap.disclosures)guard();}
    const prove=async cap=>cap.together?stillApproved(cap):final(cap);
    // The hints that somebody was given for a whole question. The second group is asked a moment later, and says which of them are not near.
    const hintKey=(cap,q)=>[cap.grant.scopeId,cap.filter||'',q].join('\n');
    function rememberHints(cap,q,ids,more) {
      const key=hintKey(cap,q),before=more&&hinted.get(key)||[];hinted.delete(key);hinted.set(key,new Set([...before,...ids]));
      if(hinted.size>32)hinted.delete(hinted.keys().next().value);
    }
    async function searchOnce(query,limit,check,deadline,timeout,options) {
      const token=local.getStore(),cap=current(token),q=String(query||'').trim();cap.query=q;cap.headEvidence=null;cap.codeHints=[];
      if(q.length>256)throw fail('query_invalid');
      const enabled=cap.config.sessionSearchIndexV1!==false,paused=cap.config.sessionSearchIndexPausedV1===true;
      let quick=options.quick===true&&cap.threadSearch;
      if(q.length<2)return{ok:true,query:q,results:[],indexed:0,scope:scope(enabled),reason:'query_too_short'};
      check();
      // 151 阶段 4A(150 S6/S7):线程搜索不在请求里建索引 —— 只 kick 后台调度器,这一发只付词法的成本。
      // 读租约(beginRead)从第一次 index.search 持到披露前出口复核之后:这段时间里后台不提交(不换 manifest、不清会话、
      // 不写向量),所以 revalidate/index_changed 不会因为后台进度把整发结果作废。等后台与请求自己驱动的 prepare 一律在租约外。
      let lease=null;const acquire=async()=>{if(!lease&&typeof index.beginRead==='function')lease=await index.beginRead({priority:quick});},drop=()=>{const release=lease;lease=null;release?.();};
      // 3.1(左栏续搜 409):界面这一发的租约交给 scope,回包发出(或整发作废)后才放;模型的线程搜索同此。观察回忆在这里放。
      const handoff=value=>{if((cap.kind==='ui'||cap.kind==='model'&&cap.threadSearch)&&lease){cap.leases.push(lease);lease=null;}return value;};
      // 4A 复审 F5:首屏不唤醒后台,只付词法成本;随后的完整请求再唤醒。
      if(enabled&&cap.threadSearch&&!paused&&!quick)index.backgroundKick();
      try{
        // A scope that names its conversations is asked for just these; it does not go on from anywhere.
        const listedOnly=!!cap.restingCatalog,metas=(await metadata(check,timeout)).sort(newestFirst),scopePart=partFrom(metas,listedOnly?'':options.from),order=scopePart.order.map(meta=>meta.id),rank=new Map(order.map((id,n)=>[id,n]));
        const preview=quick&&cap.kind==='ui'&&!listedOnly;
        const asked=SearchWords.plan(q,typeof SemanticRetrieval!=='undefined'?SemanticRetrieval.structuredIds:undefined),heads=new Map(metas.map(meta=>[meta.id,headMatch(asked,meta,!enabled)]));
        const ceiling=Math.min(50,Math.max(1,Math.floor(Number(limit)||20))),asks=cap.threadSearch&&!asked.codes.length&&SearchWords.wholeQuestion(q);
        // A question about a code: its hints from messages and those from names and summaries are put in order together.
        let codeOrder=null,codeOnly=0;const pick=!asked.codes.length?undefined:({some,reached})=>{
          const texts=new Map(some.map(one=>[one.sid,one.words])),rows=reached.filter(id=>!heads.get(id).literal&&(texts.has(id)||heads.get(id).some)).map(id=>{const head=heads.get(id),words=Math.max(texts.get(id)||0,head.some?head.words:0);return{id,named:head.named,words,bare:words<=asked.codes.length};});
          if(cap.lexicalOnly){cap.codeHints=rows.map(row=>({...row,at:cap.sources.get(row.id)?.metadata.updatedAt||''}));return[];}
          codeOrder=SessionPassages.withCode(rows).map(row=>row.id);codeOnly=rows.length-codeOrder.length;return codeOrder.slice(0,12).filter(id=>texts.has(id));
        };
        let found=null,coverage={phase:'disabled',sessions:metas.length,indexedSessions:0,pendingSessions:metas.length,complete:false,attachments:{unverifiedFullText:0},fullTextSampling:false};
        if(enabled){
          // Whatever has been found by then is shown: the last part of the time belongs to proving and sending it. In the end every
          // source is looked at once more, which takes about as long as the opening did.
          const opening=cap.together?cap.opening??=Date.now()-cap.startedAt:Date.now()-cap.startedAt,whole=deadline-cap.startedAt,reserve=Math.min(whole*0.5,Math.max(Math.min(4000,whole*0.3),opening*2)),scanUntil=deadline-reserve;
          // A page that continues from a cursor must have its own partial-word hints, including matches in titles.
          const previewHints=preview?(cut,ids)=>cut<order.length||new Set([...ids,...order.filter(id=>heads.get(id).literal)]).size>=10:null;
          const ask=async(until=scanUntil)=>{await acquire();return index.search(q,token,ceiling,{check,timeout,order,scanUntil:until,proveUntil:Math.max(deadline-reserve*0.6,until),scanned:check.scanned,hints:quick&&!preview?0:10,previewHints,pick,skipTurn:options.skipTurn,lexicalOnly:quick,also:cap.together});};
          const asking=Date.now();found=await ask();const took=Date.now()-asking;
          const pending=found.coverage.pendingSessions;
          // The first search of a scope has waited for them already, and holds the index still until the answer is out.
          if(!quick&&!paused&&pending&&found.coverage.phase!=='paused'&&!cap.leases.length){
            if(cap.threadSearch){
              // 待建的那几条点名交给后台(外部改盘、刚写过的会话都在其中)。只剩 ≤16 条时等后台把它们建完再搜一次(小库与「刚聊过
              // 几句」一发见全文);界面大库首发不等,前端按进度续拉;模型工具大库时最多等 1.5 s。等待只是等,不在请求里建。
              index.backgroundKick({result:found});
              const few=pending<=16;if(cap.kind!=='ui'||few){const before=index.mutationState(),/* the search is repeated afterwards and needs its time again, or it would replace what is known by less */until=Math.min(few?deadline-1000:Date.now()+1500,scanUntil-took*1.5-300);
                if(until>Date.now()){drop();await index.backgroundDrain({result:found,until,check});check();await acquire();
                  const after=index.mutationState();if(after.serial!==before.serial||after.active)found=await ask(Math.max(scanUntil,Date.now()+took*1.5+300));}}
            }else{drop();await index.prepare(token,{check,timeout,...(cap.exactSid?{single:true}:{})});check();found=await ask();}
          }
          if(cap.lexicalOnly)cap.pending=index.pendingOf?.(found)||[];
          coverage=paused?{...found.coverage,phase:'paused'}:found.coverage;
          if(cap.unreadable)coverage={...coverage,complete:false,background:{...coverage.background,skippedSessions:(coverage.background?.skippedSessions||0)+cap.unreadable.size}};
        }
        cap.headEvidence=new Map([...heads].map(([id,head])=>[id,new Set(head.shown)]));
        // Conversations of this part: everything from the asked place up to the one where time ran out.
        const reached=found?index.literalOf(found):{literal:[],stoppedAt:null},end=reached.stoppedAt===null?order.length:rank.get(reached.stoppedAt),part=order.slice(0,end);
        const named=part.filter(id=>heads.get(id).literal),literal=new Set([...reached.literal,...named]),rows=new Map(),some=[];
        for(const hit of found?.results||[]){
          const meta=relatedMetadata(cap,hit.reference.session?.id,hit.reference.session);if(!meta||typeof meta.id!=='string')throw fail('projection_invalid');
          const row={...meta,...(meta.brief?{briefTitle:meta.brief.title,briefGist:meta.brief.gist}:{}),snippet:hit.snippet,reference:{...hit.reference,session:meta},score:hit.score,match:hit.match};
          if(scopePart.moved.has(meta.id))row.moved=true;if(hit.match==='words')rows.set(meta.id,{row,place:hit.tier});else if(!literal.has(meta.id))some.push(row);
        }
        const placed=[...new Set([...rows.keys(),...named])].map(id=>({id,place:Math.min(rows.get(id)?.place??3,heads.get(id)?.place??3)}));
        const listed=placed.sort((a,b)=>a.place-b.place||rank.get(a.id)-rank.get(b.id)).slice(0,ceiling);
        const headRow=async(id,match)=>{
          check();const head=heads.get(id),safe=await publicMetadata(id),fields=new Map(headFields(safe,!enabled)),excerpt=head.shown.map(name=>fields.get(name)).find(Boolean);
          return excerpt===undefined?null:{...safe,...(safe.brief?{briefTitle:safe.brief.title,briefGist:safe.brief.gist}:{}),snippet:host.redact(excerpt),reference:null,score:[100,30,1,0][head.place+1]??0,match,...(scopePart.moved.has(id)?{moved:true}:{})};
        };
        const results=[];for(const item of listed){const row=rows.get(item.id)?.row||await headRow(item.id,'words');if(row)results.push(row);else literal.delete(item.id);}
        if(pick&&!found)pick({some:[],reached:part});
        if(preview&&(end<order.length||coverage.complete&&literal.size>=10))quick=false;
        if(quick)some.length=0;
        if(!quick&&literal.size<10){const texts=codeOrder?some.splice(0):some;for(const id of codeOrder||part){if(some.length>=10)break;if(literal.has(id)||some.some(row=>row.id===id))continue;const row=texts.find(row=>row.id===id)||(heads.get(id).some?await headRow(id,'some'):null);if(row)some.push(row);}}
        let changed=0,indexState=null;if(found){indexState=index.mutationState();changed=(await index.revalidate(found,token,{check,timeout})).changed;}
        await prove(cap);   // proved: from here on it goes out, even if that took a little longer
        if(indexState){const now=index.mutationState();if(indexState.active||now.active||now.serial!==indexState.serial)changed=Math.max(1,changed);}
        if(changed)return handoff({ok:true,query:q,results:[],indexed:Math.max(0,(coverage.indexedSessions||0)-changed),coverage:{...coverage,phase:'pending',pendingSessions:Math.max(coverage.pendingSessions||0,changed),complete:false},partial:true,reason:'index_changed',scope:{...scope(enabled),fullText:false}});
        if(indexState&&!cap.indexState)cap.indexState=indexState;if(asks&&!quick)rememberHints(cap,q,some.map(row=>row.id),options.from);
        return handoff({ok:true,query:q,results,total:[...literal].filter(id=>!scopePart.moved.has(id)).length,...(some.length?{some,...(asks?{asks}:{})}:{}),...(codeOnly?{codeOnly}:{}),/* the page keeps the rows of these: they were written to and wait to be read again */...(cap.kind==='ui'&&reached.rereading?.length?{rereading:reached.rereading.slice(0,64)}:{}),...(cap.kind==='ui'?unreadNames(reached.waiting,reached.cut):{}),indexed:coverage.indexedSessions,coverage,...(end<order.length?{...(listedOnly?{}:{next:scopePart.after(scopePart.order[end])}),partial:true}:{}),...(quick?{lexicalPreview:true,partial:!coverage.complete}:{}),scope:{...scope(enabled),fullText:enabled&&coverage.complete}});
      }finally{drop();}
    }
    async function search(query,limit,options={}){const cap=current(),timeout=Object.freeze(Object.assign(Error('session_search.deadline'),{code:'session_search.deadline'})),budget=Math.max(1,Math.min(30000,Number(host.searchBudgetMs)||(cap.threadSearch?15000:2500))),deadline=cap.startedAt+budget;
      let grace=0;const check=()=>{cap.assert();if(Date.now()>=deadline+grace)throw timeout;};check.scanned=()=>{grace=budget/3;};
      let quick=options.preview===true||cap.lexicalOnly===true;
      if(options.previewIfLarge===true&&cap.threadSearch&&cap.kind==='model'&&cap.config.sessionSearchIndexV1!==false){
        const key=hash([cap.access.scopeId,cap.filter,query]);
        if(!threadPreviews.has(key)&&!index.preparationComplete?.()){
          cap.searchCatalog=cap.restingCatalog??await host.catalog();cap.assert();
          if(cap.searchCatalog.length>=64){
            quick=true;threadPreviews.set(key,true);
            if(threadPreviews.size>64)threadPreviews.delete(threadPreviews.keys().next().value);
          }
        }
      }
      for(let pass=0;pass<4;pass++){try{return await searchOnce(query,limit,check,deadline,timeout,{...options,quick});}catch(error){if(error===timeout){await prove(cap);const enabled=cap.config.sessionSearchIndexV1!==false;return{ok:true,query:String(query||'').trim(),results:[],indexed:cap.threadSearch?null:0,partial:true,reason:'deadline',coverage:{phase:'timeout',sessions:cap.threadSearch?null:cap.sources.size,indexedSessions:cap.threadSearch?null:0,pendingSessions:cap.threadSearch?null:cap.sources.size,complete:false,attachments:{unverifiedFullText:cap.threadSearch?null:0},fullTextSampling:false},scope:scope(enabled)};}if(error?.code!=='privacy.disclosure_dirty'||pass===3)throw error;cap.disclosures.length=0;cap.attachmentChecks.length=0;await prove(cap);check();}}}
    // The second group, asked for on its own. It never changes or delays the first one. Its sources are only the conversations
    // that it shows; a summary is not sent along, because next to a guess it would read like the reason for it.
    async function relatedOnce(q,limit,options,until,timeout) {
      const token=local.getStore(),cap=current(token),none={ok:true,query:q,results:[]};cap.query=q;cap.headEvidence=new Map();cap.shownBefore=new Set(cap.disclosed);
      const check=()=>{cap.assert();if(Date.now()>=until)throw timeout;};
      index.backgroundKick?.();
      const release=await index.beginRead();cap.leases.push(release);
      const found=await index.related(q,token,{limit,check,timeout,rankUntil:cap.startedAt+6000,showUntil:cap.startedAt+9000,accepts:options.accepts,minimum:options.minimum,skipTurn:options.skipTurn,literalToo:options.literalToo,hints:hinted.get(hintKey(cap,q)),signal:options.signal}),results=[];
      for(const row of found.results){
        const near=Math.round(row.near*1000)/1000;
        if(row.reference){const meta=relatedMetadata(cap,row.sid,row.reference.session);results.push({...meta,...(meta.brief?{briefTitle:meta.brief.title,briefGist:meta.brief.gist}:{}),snippet:row.snippet,reference:{...row.reference,session:meta},match:'related',near});continue;}
        cap.headEvidence.set(row.sid,new Set([row.field]));
        const safe=await publicMetadata(row.sid),text=new Map(headFields(safe)).get(row.field);if(text)results.push({...safe,...(safe.brief?{briefTitle:safe.brief.title,briefGist:safe.brief.gist}:{}),snippet:host.redact(text),reference:null,match:'related',near});
      }
      await final(cap);check();
      return {...none,results,state:found.state,...(found.count?{count:found.count}:{}),...(found.far?{far:found.far}:{})};
    }
    async function related(query,limit,options={}) {
      const cap=current(),q=String(query||'').trim(),none={ok:true,query:q,results:[]},timeout=Object.freeze(Object.assign(Error('session_search.deadline'),{code:'session_search.deadline'}));
      if(q.length>256)throw fail('query_invalid');if(q.length<2)return {...none,state:'short'};if(cap.config.sessionSearchIndexV1===false)return {...none,state:'off'};
      for(let pass=0;;pass++){try{return await relatedOnce(q,limit,options,cap.startedAt+12000,timeout);}
        catch(error){if(error===timeout){await final(cap);return {...none,state:'timeout'};}if(error?.code!=='privacy.disclosure_dirty'||pass===3)throw error;cap.disclosures.length=0;cap.attachmentChecks.length=0;await final(cap);}}
    }
    function scope(enabled=true) {return{fullText:false,messageText:enabled,mode:enabled?'message_shards':'metadata_only',sampling:false,coordinate:'utf16',maxQueryChars:256,
      coverageUnit:'committed-display-message-sources',note:enabled?'搜索已提交的消息和可验证的附件正文。附件提取范围见 coverage。':'正文搜索已关闭，仅搜索会话元数据。'};}
    async function finish(value) {const cap=current();for(let pass=0;pass<4;pass++){try{const prepared=await privacy.prepareMultiSourceDisclosure(privacy.foreignView(value),[...cap.disclosed,cap.grant.scopeId],{recipient:cap.grant.scopeId,purpose:'session-search:result',sourceHash:hash(value)});cap.disclosures.push(prepared.assert);await prove(cap);return prepared.value;}catch(error){if(error.code!=='privacy.disclosure_dirty'||pass===3)throw error;cap.disclosures.length=0;await prove(cap);}}}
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
      searchTotals:()=>{const cap=current();return cap.totals?{...cap.totals,unread:cap.kind==='ui'?cap.totals.unread:[]}:null;},pendingThreads:()=>current().pending||[],codeHints:()=>current().codeHints||[],
      // Does this conversation belong to the library that was asked? Only yes or no leaves here.
      threadCounts:async(sid,filter)=>{const row=await source.inspect(sid).catch(async error=>{if(/\.deleted$/.test(String(error?.code)))return null;const head=await host.glimpse?.(sid).catch(error=>error?.code==='ENOENT'?null:undefined);return head&&{head};});if(row===undefined)return true;return !!row&&row.head.kind!=='steward'&&row.head.rawKind!=='steward'&&(!filter||host.projectKey(host.metadata(row.head).cwd)===filter);},
      // 只在后台建索引的宿主上分批：请求自己建索引的路径会拿目录清理已删会话，不能给它一份不全的目录。
      restingThreads:async()=>{if(typeof host.active!=='function'||typeof index.backgroundKick!=='function'||typeof index.resetPreparation!=='function')return null;const all=await host.catalog(),active=all.filter(sid=>host.active(sid));return{active,resting:all.filter(sid=>!active.includes(sid))};},
      withModel:(ctx,tool,filter,work,limits)=>enter('model',config=>host.modelAuthority(ctx,tool,config),filter,work,null,tool!=='observation_recall',limits),related,several,withObservation:(ctx,work)=>{if(!ctx?.session?.id||!observationMainReadAllowed(ctx))throw fail('model_scope_required');return enter('observation',config=>host.modelAuthority(ctx,'observation_recall',config),null,work,ctx.session.id);},search,metadata,publicMetadata,finish,emitUI,scope,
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
    const session=ctx.session,id=session.id,kind=session.kind,turn=ctx.turnSeq??session.turnSeq,settler=turnSettlers.get(id);
    if(tool==='steward_threads_search'&&(kind!=='steward'||config.stewardEnabledV1!==true))deny('model_scope_required');
    if(nativeToolTier(tool)!=='read'||nativeToolDisabledByPolicy(tool,config,sessionDesktopToolsOf(session))||nativeToolGate(resolvePermissionMode({session,config}),'read',tool,{})!=='allow')deny('tool_denied');
    const assert=()=>{if(ctx.session!==session||session.id!==id||session.kind!==kind||(ctx.turnSeq??session.turnSeq)!==turn||ctx.signal?.aborted||turnSettlers.get(id)!==settler||tool==='observation_recall'&&!observationMainReadAllowed(ctx))deny('destination_changed');if(InternalMcpHooks.isContext(ctx))InternalMcpHooks.assertTool(ctx,tool);};
    return{scopeId:id,assert,revalidate:async()=>{assert();}};
  };
  const uiAuthority=async(req,res)=>{if(!tokenOk(req)||!originOk(req))deny('user_scope_required');const token=RUNTIME.token;let closed=false;
    const close=()=>{if(!res.writableEnded)closed=true;},abort=()=>{closed=true;};res.on('close',close);req.on('aborted',abort);
    const assert=()=>{if(closed||req.aborted||res.destroyed||req.socket?.destroyed||RUNTIME.token!==token||!tokenOk(req)||!originOk(req))deny('destination_changed');};
    return{scopeId:'user-session-search',assert,revalidate:async()=>assert(),close(){res.removeListener('close',close);req.removeListener('aborted',abort);}};
  };
  sessionFullTextConsumers=SessionFullTextConsumers.create({active:id=>turnSettlers.has(id)||sessionWriteChains.has(id)||sessionFullTextHeadWrites.has(id),readConfig,configGeneration:()=>configReadGeneration,uiAuthority,modelAuthority,
    source:createSessionFullTextSource,sourceSerial:typeof sessionFullTextSourceSerial==='function'?sessionFullTextSourceSerial:undefined,metadata:head=>sessionMeta(head,null,{committedOnly:true}),projectKey:cwd=>cwd?'project:'+projectKeyForCwd(cwd):'',
    // The head of a conversation that is being written right now: enough to tell whose it is, never shown.
    glimpse:async id=>JSON.parse(await readSessionHeadText(id)),redact,privacy:PrivacyGateway,
    catalog:async()=>{const entries=await fsp.readdir(paths.sessions,{withFileTypes:true}),ids=[];const seen=new Set();for(const entry of entries){const match=/^([A-Za-z0-9_-]{1,64})\.json$/i.exec(entry.name);if(!match||safeSessionId(match[1])!==match[1])continue;const key=process.platform==='win32'?match[1].toLowerCase():match[1];if(!entry.isFile()||entry.isSymbolicLink()||seen.has(key))deny('catalog_invalid');seen.add(key);ids.push(match[1]);}return ids.sort();},bindIndex:disclosure=>SessionFullTextHooks.bind(disclosure)});
  return sessionFullTextConsumers;
}
// A search reads every conversation and refuses when one of them changes meanwhile, so that no stale text gets out. With
// several conversations at work that is the rule and not the exception. The second way round: ask small groups of resting
// conversations which of them may match, a scope and a short moment each, then make the real search, with all its checks,
// over those few alone. What the others write no longer matters to it. Every conversation that was not searched is counted.
const SEARCH_GROUP = 64, SEARCH_FINALISTS = 50, SEARCH_FRESH = 14, SEARCH_PAUSES_MS = [60, 120, 250, 500, 1000], SEARCH_TOTAL_MS = 45000;
// open(limits, work) runs work in one scope. own: the conversation that asks. filter: the project that the interface chose.
// words: what work searches for besides the query, all in its one scope. The groups are then asked for the query and every word
// in one go, each question gets its own last step (one(question)), and compose(search) puts the answers together as work does.
async function searchSettledThreads(open, work, query, { signal, own = '', filter = null, words = [], one = work, compose = null } = {}) {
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
  const answer = found => found ? found.value : { ok: false, code: 'threads_search.busy', retryable: true,
    error: '其他聊天正在写入，这次没能搜完，不能据此说没有结果。请先做别的步骤，稍后用同样的关键词再搜一次。' };
  if (!library) return answer(await again(() => null, work));   // an index that is built inside the request needs the whole library
  const judged = new Map(), questions = [query, ...words].map(asked => ({ asked, left: new Set(library.active), untimely: new Set(), hits: new Map(), hints: [], waiting: new Set(),
    totals: { sessions: 0, indexed: 0, pending: 0, literal: 0, taken: 0, skipped: 0, cut: 0, cutThread: '' } }));
  const resting = async ids => { const now = new Set((await SessionFullTextHooks.restingThreads()).resting); return ids.filter(id => now.has(id)); };
  const askGroup = async ask => {
    const values = [];
    for (const { asked } of questions) values.push(await ask(asked, async () => {
      const value = await SessionFullTextHooks.search(asked, 50);
      if (value.reason === 'index_changed') throw failure('session_search.index_changed');
      return { ...value, waiting: SessionFullTextHooks.pendingThreads(), hints: SessionFullTextHooks.codeHints() };
    }));
    return values;
  };
  for (let n = 0; n < library.resting.length; n += SEARCH_GROUP) {
    const group = library.resting.slice(n, n + SEARCH_GROUP);
    const part = late() ? null : await again(async () => ({ ids: await resting(group), lexicalOnly: true }), words.length ? () => SessionFullTextHooks.several(words, askGroup) : () => askGroup((_, search) => search()));
    for (const [at, { left, untimely, hits, hints, waiting, totals }] of questions.entries()) {
      const value = part?.value[at], done = part && value.reason !== 'deadline' && !value.coverage?.unsearchedSessions, searched = new Set(done ? part.given.ids : []);
      for (const id of group) if (!searched.has(id)) { left.add(id); if (!part ? late() : part.given.ids.includes(id)) untimely.add(id); }
      if (!searched.size) continue;
      const { results, coverage, waiting: unread, total } = value;
      totals.sessions += coverage?.sessions || 0; totals.indexed += coverage?.indexedSessions || 0; totals.literal += total || 0; totals.cut += coverage?.cutShort || 0; totals.cutThread ||= value.cut || '';
      for (const row of results) hits.set(row.id, row); hints.push(...value.hints);
      for (const id of unread) waiting.add(id);
    }
  }
  const lastStep = async ({ asked, left, untimely, hits, hints, waiting, totals }) => {
    // A conversation that was unread in its group and has been deleted since then is neither unread nor part of the library.
    const counted = async finalists => {
      const now = await SessionFullTextHooks.restingThreads(), here = new Set([...now.resting, ...now.active]), late = [...waiting].filter(id => here.has(id)), still = late.filter(id => !finalists.includes(id));
      return { still, numbers: { ...totals, sessions: totals.sessions - (waiting.size - late.length), indexed: totals.indexed + late.length - still.length, pending: still.length } };
    };
    const ranked = [...hits.values()].sort((x, y) => (y.score || 0) - (x.score || 0) || String(y.updatedAt || '').localeCompare(String(x.updatedAt || ''))).map(row => row.id);
    const top = ranked.slice(0, SEARCH_FINALISTS);
    totals.taken = top.length;
    // Text written a moment ago is not in the index yet: the newest of those go along, and the real search has them indexed.
    // For a question about a code the conversations that hold it go along as well. Which ones is decided for the whole library, as in a quiet one.
    const inOrder = SessionFullTextHooks.withCode(hints.sort((x, y) => String(y.at).localeCompare(String(x.at)))), codes = hits.size < 10 ? inOrder.slice(0, 12).map(row => row.id).filter(id => !hits.has(id)) : [];
    totals.codeOnly = hints.length - inOrder.length;
    const finalists = [...top, ...codes, ...await SessionFullTextHooks.newestThreads([...waiting].filter(id => !hits.has(id) && !codes.includes(id)), SEARCH_FRESH)];
    return answer(await again(async () => {
      const ids = await resting(finalists), now = new Set(ids), out = [...new Set([...left, ...finalists.filter(id => !now.has(id))])].filter(id => id !== own);
      const unjudged = out.filter(id => !judged.has(id));
      for (let n = 0; n < unjudged.length && !late() && !stopped(); n += 16) {
        await Promise.all(unjudged.slice(n, n + 16).map(async id => judged.set(id, await SessionFullTextHooks.threadCounts(id, filter))));
      }
      if (stopped()) throw failure('session_search.destination_changed');
      // Out of time: those that nobody looked at may belong elsewhere, so the number is only a rough one.
      const counting = out.filter(id => judged.get(id) !== false), { still, numbers } = await counted(finalists);
      return { ids, totals: { ...numbers, unread: own ? [] : [...out.filter(id => judged.get(id) === true), ...still], skipped: counting.filter(id => !untimely.has(id)).length, unsearched: counting.filter(id => untimely.has(id)).length, rough: out.some(id => !judged.has(id)) } };
    }, () => one(asked)));
  };
  return compose ? compose(asked => lastStep(questions.find(question => question.asked === asked))) : lastStep(questions[0]);
}
// The second group touches only what it shows. If just that changes meanwhile, it is asked again a moment later.
async function relatedAgain(open, { signal } = {}) {
  for (let attempt = 0;; attempt++) {
    try { return await open(); }
    catch (error) {
      if (attempt >= 3 || signal?.aborted || !/^session_(search|fulltext|fulltext_source)\.(source_changed|disclosure_changed|index_changed|busy|deleted)$/.test(String(error?.code))) throw error;
      await new Promise(resolve => setTimeout(resolve, SEARCH_PAUSES_MS[attempt]));
    }
  }
}
// Whom the numbers of unread conversations are made of, for the page: when one of them is deleted there, it is no longer counted.
// Among more than 64 it makes no difference.
function unreadNames(waiting = [], cut = '') {
  const ids = [...new Set(waiting)];
  return { ...(ids.length && ids.length <= 64 ? { waiting: ids } : {}), ...(cut ? { cut } : {}) };
}
// Said inside the scope: the numbers of the whole library, not those of the few that the last step looked at.
async function withSearchTotals(work) {
  const found = await work(), totals = SessionFullTextHooks.searchTotals?.();
  if (!totals || !found?.ok) return found;
  // The last step took the best of the groups along, and the newest texts that were not in the index yet.
  const total = Number.isSafeInteger(found.total) ? { total: Math.max(found.total, totals.literal - totals.taken + found.total) } : {};
  // The groups went through the whole library, wherever the caller wanted to go on from.
  const unsearched = (totals.unsearched || 0) + (found.coverage?.unsearchedSessions || 0), cut = Math.max(totals.cut || 0, found.coverage?.cutShort || 0);
  const rereading = [...new Set([...(found.rereading || []), ...(totals.unread || [])])].slice(0, 64);
  // Without numbers there is nothing to name. Cut in a group and another one in the last step: only one of them is in the number.
  const names = found.reason ? {} : unreadNames([...(totals.unread || []), ...(found.waiting || [])], found.cut && totals.cutThread && found.cut !== totals.cutThread ? '' : found.cut || totals.cutThread);
  const notes = { whole: true, ...(totals.codeOnly ? { codeOnly: totals.codeOnly } : {}), ...(rereading.length ? { rereading } : {}), /* instead of what the last step alone named */ ...(found.cut ? { cut: undefined } : {}), ...names, ...(unsearched && !totals.skipped ? { skippedNote: unsearched + ' 条聊天这次没来得及搜。稍后再搜一次。' } : {}), ...(totals.skipped ? { skippedActive: totals.skipped, skippedNote: (totals.rough ? '大约 ' : '') + totals.skipped + ' 条聊天正在运行或刚改过，没有搜。' + (unsearched ? '另有 ' + unsearched + ' 条没来得及搜。' : '') + '要找的内容若在其中，稍后再搜。' } : {}) };
  // With the index off only titles and summaries were compared: there is nothing indexed to count.
  if (found.degraded === 'index_disabled' || found.scope?.messageText === false) return { ...found, ...total,
    ...(found.coverage ? { coverage: { ...found.coverage, sessions: totals.sessions, complete: false, ...(unsearched ? { unsearchedSessions: unsearched } : {}) } } : {}), ...(totals.skipped || unsearched ? { partial: true } : {}), ...notes };
  if (found.reason) return { ...found, partial: true, ...notes };
  const left = found.coverage?.pendingSessions || 0, pending = totals.pending + left, indexed = Math.max(0, totals.indexed - left);
  const complete = !pending && !totals.skipped && !unsearched && !cut;
  return { ...found, ...total, indexed, coverage: { ...found.coverage, sessions: totals.sessions, indexedSessions: indexed, pendingSessions: pending, complete, ...(unsearched ? { unsearchedSessions: unsearched } : {}), ...(cut ? { cutShort: cut } : {}) },
    ...(complete ? {} : { partial: true }), ...notes };
}

Object.assign(SessionFullTextHooks,{
  settled:searchSettledThreads,withSearchTotals,several:(queries,work)=>getSessionFullTextConsumers().several(queries,work),
  searchTotals:()=>getSessionFullTextConsumers().searchTotals(),pendingThreads:()=>getSessionFullTextConsumers().pendingThreads(),codeHints:()=>getSessionFullTextConsumers().codeHints(),
  restingThreads:()=>getSessionFullTextConsumers().restingThreads(),threadCounts:(sid,filter)=>getSessionFullTextConsumers().threadCounts(sid,filter),
  newestThreads:async(ids,count)=>{const dated=await Promise.all(ids.map(async sid=>({sid,at:await fsp.stat(path.join(paths.sessions,sid+'.json')).then(stat=>stat.mtimeMs,()=>0)})));return dated.sort((x,y)=>y.at-x.at).slice(0,count).map(row=>row.sid);},
  semanticDisabled:()=>getSessionFullTextConsumers().semanticDisabled(),
  withUI:(req,res,filter,work,limits)=>getSessionFullTextConsumers().withUI(req,res,filter,work,limits),
  withModel:(ctx,tool,filter,work,limits)=>getSessionFullTextConsumers().withModel(ctx,tool,filter,work,limits),
  withObservation:(ctx,work)=>getSessionFullTextConsumers().withObservation(ctx,work),
  search:(query,limit,options)=>getSessionFullTextConsumers().search(query,limit,options),related:(query,limit,options)=>getSessionFullTextConsumers().related(query,limit,options),
  settledRelated:relatedAgain,mix:SessionPassages.mix,withCode:SessionPassages.withCode,metadata:()=>getSessionFullTextConsumers().metadata(),
  retireSession:id=>getSessionFullTextConsumers().retireSession(id),
  publicMetadata:id=>getSessionFullTextConsumers().publicMetadata(id),finish:value=>getSessionFullTextConsumers().finish(value),
  emitUI:(value,emit)=>getSessionFullTextConsumers().emitUI(value,emit),scope:enabled=>getSessionFullTextConsumers().scope(enabled),
});
