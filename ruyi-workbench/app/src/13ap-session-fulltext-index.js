// Complete message-source shards; source authority and disclosure remain with
// the existing session/storage/privacy owners. No embeddings or corpus sampling.
const SessionFullTextIndex = ((io,p,c) => {
  // 150 号文 S1 的失败分类(00-boot);单文件 vm 夹具没装它时保守:不包、不降级(同修前)。
  const semanticFailures=typeof SemanticFailurePolicy!=='undefined'?SemanticFailurePolicy:{guard:fn=>fn,degradable:()=>false};
  const FORMAT=3,SCHEMA=1,CHARS=4096,OVERLAP=256,SHARD_BYTES=256*1024,MANIFEST_BYTES=4*1024*1024;
  const PREPARE_SLICE_MS=1500;
  // 151 阶段 4A(150 S6/S7/S14/U5):后台增量建索引、持久向量、短查询语义噪声。
  const VECTOR_FILE='vectors.json',VECTOR_BYTES=SessionPassages.FILE_BYTES;
  // Fresh numbers are written after this many passages or this much time, not after every slice: the file of a long
  // conversation is large and is written as a whole.
  const VECTOR_WRITE_PASSAGES=256,VECTOR_WRITE_MS=60000;
  const BACKGROUND_SLICE_MS=200,BACKGROUND_GAP_MS=40,BACKGROUND_BUSY_RETRY_MS=300,BACKGROUND_SESSION_BUDGET_MS=30000,BACKGROUND_MAX_BUDGET_MS=240000,BACKGROUND_SKIP_RETRY_MS=60000,BACKGROUND_ENCODE_BATCH=8,BACKGROUND_SCOPE='session-index-background',BACKGROUND_QUIET_MS=1500,BACKGROUND_MAX_YIELDS=2,BACKGROUND_BUSY_SLICE_EVERY_MS=3000,BACKGROUND_ENCODE_BATCH_MS=150,BACKGROUND_ENCODE_RETRY_MS=5000,BACKGROUND_ENCODE_GAP_MS=50,BACKGROUND_BUSY_YIELD_MS=25;
  // 4A 复审 F1:后台计时器在模块加载时(不在任何请求里)取的异步上下文里排,不继承排它那一刻的请求 AsyncLocalStorage
  // (观察回忆请求开着时 restrictedCatalog 只给 [exactSid],带进后台会把别的会话当「已删」清掉)。
  const BACKGROUND_ROOT=new (require('node:async_hooks').AsyncResource)('session-fulltext-background');
  const EXCLUSIVE_YIELDED=Object.freeze({exclusiveYielded:true});
  const pauseBriefly=ms=>new Promise(resolve=>typeof setTimeout==='function'?setTimeout(resolve,ms):typeof setImmediate==='function'?setImmediate(resolve):resolve());
  const ATTACHMENT_REFS_PER_MESSAGE=16,ATTACHMENT_REFS_PER_SESSION=64,ATTACHMENT_DOCS_PER_SESSION=2;
  const HEX=/^[a-f0-9]{64}$/,GEN=/^[a-f0-9]{32}$/;
  const NORMALIZER='fullfield-nfkc-upper-nfkc-space/v1;unicode='+process.versions.unicode+';icu='+process.versions.icu+';v8='+process.versions.v8;
  const fail=suffix=>Object.assign(Error('session_fulltext.'+suffix),{code:'session_fulltext.'+suffix,apiCode:'session_fulltext.'+suffix,statusCode:409});
  const hash=value=>c.createHash('sha256').update(value).digest('hex');
  const digest=value=>hash(JSON.stringify(value));
  const integer=value=>Number.isSafeInteger(value)&&value>=0;
  const id=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{1,64}$/.test(value)&&!value.startsWith('_');
  const clone=value=>JSON.parse(JSON.stringify(value));
  const keys=value=>value&&typeof value==='object'&&!Array.isArray(value)?Object.keys(value).sort().join(','):'';
  // 151 阶段 2F:逐会话的 I/O(扫索引、回读源头、复核 manifest)原来 4 个一批、等这批最慢的那个,负载下一次慢 I/O 让
  // 另外三路空等。改为有界的滑动窗口:完成的结果按原顺序同步交给 onSettled(累计、截断、预览早停的账与修前逐批时同序);
  // 「重排窗口」也有界 —— 第 at 条只有在 at-已交付 < width 且在飞数 < width 时才起,否则这一路等一个空位(不退出),
  // 所以一条慢的排头最多让 width 条结果压在它后面,预览早停(stop() 只看已按序交付的结果)和 width 函数(预览按
  // 「还差几条」收窄)给出的回读上界不会因为排头慢而失效(2F 复审应改 1)。交付后只留状态与失败原因,不留值,峰值
  // 内存不随库的大小增长(复审应改 2)。某一条失败(或 onSettled 抛错)后不再起新的,已起的等完;返回原序的 settled
  // 前缀(值已释放)与是否早停;调用方按修前的口径从中取错。
  const POOL_WIDTH=8;
  async function orderedPool(items,work,options={}){
    const width=typeof options.width==='function'?options.width:()=>options.width||POOL_WIDTH,stop=options.stop||(()=>false),onSettled=options.onSettled||(()=>{});
    const out=new Array(items.length);let next=0,committed=0,inFlight=0,failed=false,stopped=false,commitError=null,waiters=[];
    const commit=()=>{while(!failed&&committed<next&&out[committed]){const row=out[committed];if(row.status==='rejected'){failed=true;break;}try{onSettled(row.value,committed);}catch(error){failed=true;commitError={error};break;}out[committed]={status:'fulfilled'};committed++;}};
    const wake=()=>{const list=waiters;waiters=[];for(const resolve of list)resolve();};
    const lane=async()=>{while(!failed&&next<items.length){if(stop()){stopped=true;break;}const limit=Math.max(1,Math.min(POOL_WIDTH,width()));
      if(inFlight>=limit||next-committed>=limit){if(inFlight===0)break;await new Promise(resolve=>waiters.push(resolve));continue;}
      const at=next++;inFlight++;try{out[at]={status:'fulfilled',value:await work(items[at],at)};}catch(reason){out[at]={status:'rejected',reason};failed=true;}inFlight--;commit();wake();}
      wake();};
    await Promise.all(Array.from({length:Math.min(POOL_WIDTH,items.length)},lane));
    if(commitError)throw commitError.error;
    return {settled:out.slice(0,next),stopped:stopped&&!failed&&next<items.length};
  }
  const poolFailure=(settled,timeout)=>{const failures=settled.filter(row=>row.status==='rejected');return failures.length?(failures.find(row=>row.reason!==timeout&&row.reason?.code!=='privacy.disclosure_dirty')||failures.find(row=>row.reason!==timeout)||failures[0]).reason:null;};
  // The payload format is independent from the encrypted Store schema/AAD.
  // Array fields retain their own original UTF-16 coordinate spaces; no JSON
  // serialization, joined preview, or fabricated message offsets become text.
  function inspectSources(row){
    const parts=[];let unverified=false;
    const array=(value,field)=>{if(!Array.isArray(value)){if(value!=null)unverified=true;return;}
      value.forEach((part,n)=>{if(typeof part==='string')parts.push({field:field+'.'+n,text:part});
        else if(part&&typeof part==='object'&&!Array.isArray(part)&&typeof part.text==='string')parts.push({field:field+'.'+n+'.text',text:part.text});
        else unverified=true;});};
    if(typeof row.content==='string')parts.push({field:'content',text:row.content});else if(row.content!=null)array(row.content,'content');
    if(row.blocks!=null)array(row.blocks,'blocks');
    if(Array.isArray(row.segments))row.segments.forEach((segment,n)=>{if(typeof segment?.text==='string')parts.push({field:'segments.'+n+'.text',text:segment.text});});
    if(Array.isArray(row.attachments))row.attachments.forEach((attachment,n)=>{for(const field of ['textPreview','transcript','ocrText'])if(typeof attachment?.[field]==='string')parts.push({field:'attachments.'+n+'.'+field,text:attachment[field],attachment:true});});
    return {parts,unverified};
  }
  const sources=row=>inspectSources(row).parts;
  // FORMAT3 windows are canonical units, with bounded origin runs. A single
  // original grapheme can span many windows without ever storing its raw text
  // as an oversized shard row or allocating one mapping slot per original unit.
  // Compatibility decomposition can join ORIGINAL grapheme boundaries (for
  // example Hangul compatibility jamo). Retain the final already-canonical
  // output grapheme and normalize its boundary with the next source unit before
  // emitting any stable prefix. Expanded units retain their entire raw origin.
  // 150 S5 快速路径(06h9 SemanticOriginalWindows 有逐字节相同的副本,unit/fulltext-canonical-fast-path.test.js 钉两份一致、
  // 并在差分语料上与修前实现逐字节比对)。修前每个原字素调 3 次 Intl.Segmenter.segment(),中文 100 KB 要秒级。
  // canonicalUnit(code) 只对「单码元、规范化结果 d 也是单码元、d 自身再规范化不变、d 属于字素簇断点恒为 Other 的白名单
  // (TAB/LF/VT/FF、可打印 ASCII、BMP 汉字、U+2010–2027 标点、U+3001–3029 中日标点)且不是 Extended_Pictographic / Grapheme_Extend」
  // 的码元给出 d,其余一律 -1 走原路径。白名单里任意两码元之间按 GB4/GB5/GB999 必断(白名单不含 CR,没有 CR×LF),所以当尾巴与来者都是白名单码元时,
  // 原路径三次切分的结果可以直接写出:先吐出尾巴(再规范化不变),来者成为新尾巴、坐标 [index,index+1)、linear。
  // 结果按码元记在进程内 64K 表里(每个码元只算一次)。吐出的连续线性单码元组合并成一组(每组不超过 CHARS):
  // canonicalPieces 按 \s+|\S+ 切、sliceWindows 把首尾相接的线性段并进同一 run,与逐字一组的缓冲区、ranges、切窗点完全相同。
  const CANONICAL_UNITS=new Int32Array(65536);
  function canonicalUnit(code){
    let value=CANONICAL_UNITS[code];
    if(value===0){const output=canonicalText(String.fromCharCode(code));
      value=output.length===1&&/^[\x09-\x0c\x20-\x7e\u2010-\u2027\u3001-\u3029\p{Script=Han}]$/u.test(output)&&!/[\p{Extended_Pictographic}\p{Grapheme_Extend}]/u.test(output)&&canonicalText(output)===output?output.charCodeAt(0)+1:-1;
      CANONICAL_UNITS[code]=value;}
    return value>0?value-1:-1;
  }
  function* canonicalGroups(text){
    let tail=null,run=null;
    for(const part of segmenter.segment(text)){
      const code=part.segment.length===1&&tail!==null&&tail.text.length===1&&canonicalUnit(tail.text.charCodeAt(0))===tail.text.charCodeAt(0)?canonicalUnit(part.segment.charCodeAt(0)):-1;
      if(code>=0){const linear=tail.to-tail.from===1;
        if(run&&run.linear&&linear&&run.to===tail.from&&run.text.length<CHARS){run.text+=tail.text;run.to=tail.to;}
        else{if(run)yield run;run={text:tail.text,from:tail.from,to:tail.to,linear};}
        tail={text:code===part.segment.charCodeAt(0)?part.segment:String.fromCharCode(code),from:part.index,to:part.index+1,linear:true};continue;}
      if(run){yield run;run=null;}
      const incoming=canonicalText(part.segment),boundary=tail?tail.text.length:0,joined=(tail?tail.text:'')+incoming;let next=null;
      for(const unit of segmenter.segment(joined)){const from=unit.index<boundary?tail.from:part.index,to=unit.index+unit.segment.length>boundary?part.index+part.segment.length:tail.to;
        for(const normalized of segmenter.segment(canonicalText(unit.segment))){if(next)yield next;next={text:normalized.segment,from,to,linear:normalized.segment.length===1&&to-from===1};}
      }
      tail=next;
    }
    if(run)yield run;
    if(tail)yield tail;
  }
  function* canonicalPieces(text){
    let whitespace=null;
    function* asciiParts(){for(let index=0;index<text.length;index+=CHARS)yield {text:text.slice(index,index+CHARS).toUpperCase(),from:index,to:Math.min(text.length,index+CHARS),linear:true};}
    const parts=/^[\x00-\x7f]*$/.test(text)?asciiParts():canonicalGroups(text),blankUnit=/\s/u;
    for(const part of parts){
      if(part.text.length===1){const linear=part.linear,from=part.from,to=linear?from+1:part.to;
        if(blankUnit.test(part.text)){if(whitespace)whitespace.to=to;else whitespace={from,to};continue;}
        if(whitespace){yield {text:' ',from:whitespace.from,to:whitespace.to,linear:false};whitespace=null;}
        yield {text:part.text,from,to,linear};continue;}
      const matcher=/\s+|\S+/gu;let match;
      while((match=matcher.exec(part.text))){const blank=/^\s/u.test(match[0]),linear=part.linear,from=linear?part.from+match.index:part.from,to=linear?from+match[0].length:part.to;
        if(blank){if(whitespace)whitespace.to=to;else whitespace={from,to};continue;}
        if(whitespace){yield {text:' ',from:whitespace.from,to:whitespace.to,linear:false};whitespace=null;}
        yield {text:match[0],from,to,linear};
      }
    }
    if(whitespace)yield {text:' ',from:whitespace.from,to:whitespace.to,linear:false};
  }
  function rangeAt(ranges,position){for(const run of ranges)if(position>=run[0]&&position<run[0]+run[1])return run.length===3?{from:run[2]+position-run[0],to:run[2]+position-run[0]+1}:{from:run[2],to:run[3]};throw fail('shard_invalid');}
  // 150 S5 切片缓存:输出只取决于正文本身(规则、CHARS/OVERLAP、unicode/icu 版本在进程内不变),所以键就是正文字符串本身
  // (比 contentRevision 更严:不会撞、正文一变就不命中;revision 变而正文没变只是照样命中同一结果)。只在内存。
  // 上限按真实堆估算(字符串按 2 字节/字计、键正文也计入,ranges 压成每段 4 个 Int32 的平铺数组、按 1.5 倍计,每窗另计 4 KB 对象开销;实测英文 22–44 万字真实留存(含键正文)约为估算的 0.6–0.8):
  // 单份 ≤32 MB、单条 ≤8 MB(正文超过 maxEntryBytes/5 字不进缓存),13ap 与 06h9 两份合计 ≤64 MB;填充中途也按上限淘汰,
  // 单条超限就当场退出缓存。闲置 120 s 过期:每次调用惰性淘汰,另有 unref 的定时清扫(只在缓存非空时挂着,加载模块不起定时器)。
  // clearSliceCache() 供撤销、暂停、维护与策略变化时清空。1024 字以下不进缓存。按需扩展:先到的消费者提前 break 也只算到
  // 它要的那几窗,后来者接着往下算;生成器抛错就整条丢弃并原样上抛。每次吐出的都是新对象(ranges 现造),缓存里的原件不外泄。
  // 清空世代(generation):每次 clearSliceCache() 加一。slices(text,generation) 的世代默认取调用那一刻;搜索/请求在读正文之前
  // 先取世代传进来。世代落后于当前的调用只给自己的消费者现算,既不读也不写缓存 —— 清空前读到的正文不会在清空后被放回去。
  const SLICE_CACHE={entries:new Map(),bytes:0,minChars:1024,maxBytes:33554432,maxEntryBytes:8388608,maxEntries:128,idleMs:120000,timer:null,generation:0};
  function sliceCacheEvict(key,entry){
    const cache=SLICE_CACHE;if(!entry.live)return;entry.live=false;if(cache.entries.get(key)===entry)cache.entries.delete(key);cache.bytes-=entry.bytes;
  }
  function clearSliceCache(){
    const cache=SLICE_CACHE;cache.generation++;for(const [key,entry] of cache.entries)sliceCacheEvict(key,entry);cache.entries.clear();cache.bytes=0;
    if(cache.timer!==null){if(typeof clearTimeout==='function')clearTimeout(cache.timer);cache.timer=null;}
  }
  function sweepSliceCache(now,keep=null){
    const cache=SLICE_CACHE;
    for(const [key,entry] of cache.entries){if(entry===keep||now-entry.used<=cache.idleMs&&cache.entries.size<=cache.maxEntries&&cache.bytes<=cache.maxBytes)break;sliceCacheEvict(key,entry);}
    if(cache.timer===null&&cache.entries.size&&typeof setTimeout==='function'){const timer=setTimeout(()=>{if(cache.timer===timer){cache.timer=null;sweepSliceCache(Date.now());}},cache.idleMs>>2);cache.timer=timer;if(typeof timer?.unref==='function')timer.unref();}
  }
  function slices(text,generation=SLICE_CACHE.generation){return cachedSlices(text,generation);}
  function* cachedSlices(text,generation){
    const cache=SLICE_CACHE;if(text.length<cache.minChars||text.length*5>cache.maxEntryBytes){yield* sliceWindows(text);return;}
    const now=Date.now(),current=generation===cache.generation;sweepSliceCache(now);
    let entry=current?cache.entries.get(text):undefined;
    if(entry){cache.entries.delete(text);cache.entries.set(text,entry);entry.used=now;}
    else{entry={windows:[],source:sliceWindows(text),failure:null,done:false,live:current,bytes:2*text.length+64,used:now};if(current){cache.entries.set(text,entry);cache.bytes+=entry.bytes;sweepSliceCache(now,entry);}}
    for(let index=0;;index++){
      if(index===entry.windows.length){
        if(entry.failure)throw entry.failure;if(entry.done)return;
        let next;try{next=entry.source.next();}catch(error){entry.failure=error;entry.source=null;sliceCacheEvict(text,entry);throw error;}
        if(next.done){entry.done=true;entry.source=null;return;}
        const value=next.value,flat=new Int32Array(value.ranges.length*4);let at=0;for(const run of value.ranges){flat[at++]=run[0];flat[at++]=run[1];flat[at++]=run[2];flat[at++]=run.length===4?run[3]:-1;}
        const size=2*value.text.length+flat.byteLength+(flat.byteLength>>1)+4096;entry.windows.push({canonicalStart:value.canonicalStart,start:value.start,end:value.end,text:value.text,flat});entry.bytes+=size;
        if(entry.live){cache.bytes+=size;if(entry.bytes>cache.maxEntryBytes)sliceCacheEvict(text,entry);else sweepSliceCache(Date.now(),entry);}
      }
      const window=entry.windows[index],flat=window.flat,ranges=[];
      for(let at=0;at<flat.length;at+=4)ranges.push(flat[at+3]<0?[flat[at],flat[at+1],flat[at+2]]:[flat[at],flat[at+1],flat[at+2],flat[at+3]]);
      yield {canonicalStart:window.canonicalStart,start:window.start,end:window.end,text:window.text,ranges};
    }
  }
  function* sliceWindows(text){
    // Short printable ASCII and NFKC-stable basic Han characters each occupy
    // one UTF-16 unit and form separate graphemes. Only space runs collapse.
    if(text.length>0&&text.length<=CHARS&&!/[^\x20-\x7e\u4e00-\u9fff]/.test(text)&&text.normalize('NFKC')===text){
      const ranges=[];let origin=0,at=0,space;
      const spaces=/ +/g;
      while((space=spaces.exec(text))){
        const width=space.index-origin;
        if(width){ranges.push([at,width,origin]);at+=width;}
        ranges.push([at++,1,space.index,spaces.lastIndex]);origin=spaces.lastIndex;
      }
      if(origin<text.length)ranges.push([at,text.length-origin,origin]);
      yield {canonicalStart:0,start:0,end:text.length,text:text.toUpperCase().replace(/ +/g,' '),ranges};
      return;
    }
    let buffer='',ranges=[],absolute=0,lastYield=0;
    const append=(value,from,to,linear)=>{const at=buffer.length,prior=ranges[ranges.length-1];buffer+=value;
      if(prior&&prior[0]+prior[1]===at&&prior.length===(linear?3:4)&&(linear?prior[2]+prior[1]===from:prior[2]===from&&prior[3]===to))prior[1]+=value.length;
      else ranges.push(linear?[at,value.length,from]:[at,value.length,from,to]);
    };
    const selected=end=>ranges.filter(run=>run[0]<end).map(run=>[run[0],Math.min(run[1],end-run[0]),...run.slice(2)]);
    const window=end=>{const chosen=selected(end),start=rangeAt(chosen,0).from,finish=rangeAt(chosen,end-1).to;lastYield=absolute+end;return{canonicalStart:absolute,start,end:finish,text:buffer.slice(0,end),ranges:chosen};};
    const drop=count=>{buffer=buffer.slice(count);ranges=ranges.filter(run=>run[0]+run[1]>count).map(run=>{const begin=Math.max(run[0],count),length=run[0]+run[1]-begin;return run.length===3?[begin-count,length,run[2]+begin-run[0]]:[begin-count,length,run[2],run[3]];});absolute+=count;};
    for(const part of canonicalPieces(text)){for(let offset=0;offset<part.text.length;){const count=Math.min(CHARS+1-buffer.length,part.text.length-offset),value=part.text.slice(offset,offset+count);append(value,part.linear?part.from+offset:part.from,part.linear?part.from+offset+count:part.to,part.linear);offset+=count;
        if(buffer.length>CHARS){let end=CHARS;if(/[\uDC00-\uDFFF]/.test(buffer[end]))end--;yield window(end);let count=end-OVERLAP;if(/[\uDC00-\uDFFF]/.test(buffer[count]))count--;drop(count);}
      }}
    if(buffer.length&&absolute+buffer.length>lastYield)yield window(buffer.length);
  }
  function rangesValid(row){let at=0,priorFrom=-1,priorTo=-1;if(!Array.isArray(row.ranges)||!row.ranges.length||row.ranges.length>CHARS)return false;
    for(const run of row.ranges){if(!Array.isArray(run)||![3,4].includes(run.length)||run.some(value=>!integer(value))||run[0]!==at||run[1]===0)return false;const from=run[2],to=run.length===3?from+run[1]:run[3];if(!integer(to)||from<row.start||to>row.end||to<=from||from<priorFrom||to<priorTo)return false;priorFrom=from;priorTo=to;at+=run[1];}
    return at===row.text.length&&rangeAt(row.ranges,0).from===row.start&&rangeAt(row.ranges,at-1).to===row.end;
  }
  const segmenter=new Intl.Segmenter('und',{granularity:'grapheme'});
  // Default uppercase has no word-final lowercase context. Normalize after
  // expansion as well, so composed/decomposed case-equivalent inputs agree.
  const canonicalText=text=>text.normalize('NFKC').toUpperCase().normalize('NFKC');
  const normalize=text=>canonicalText(text).replace(/\s+/g,' ');
  // 语义窗口:shard 行里每 96 码元一窗、相邻重叠 16(不切开代理对)。检索与后台编码共用这一个生成器,窗口坐标逐个相同。
  function* semanticWindows(text){for(let at=0;at<text.length;){let next=Math.min(text.length,at+96);if(next<text.length&&text.charCodeAt(next)>=0xdc00&&text.charCodeAt(next)<=0xdfff)next--;yield {at,next};
    if(next===text.length)break;let following=next-16;if(text.charCodeAt(following)>=0xdc00&&text.charCodeAt(following)<=0xdfff)following--;at=following;}}
  // 持久向量的键:会话 + 消息序号 + 来源字段 + 消息内容修订(整行摘要)+ 窗口坐标与窗口摘要。消息没变就复用(重建索引换
  // generation/epoch 不作废),消息一变 contentRevision 就变;模型指纹另记在文件里,换模型整份不用。
  const windowVectorKey=(sid,ordinal,source,revision,canonicalStart,at,start,end,windowHash)=>hash(JSON.stringify(['fulltext-window-v1',sid,ordinal,source,revision,canonicalStart,at,start,end,windowHash]));
  // 150 S5(2D 复审 F3):撤销、暂停、进出维护、写入策略变化时清空两份切片缓存(本模块与 06h9),已删或已改策略的会话明文
  // 不留在堆里;关闭索引后没人再调切片,条目由 unref 定时清扫在闲置期满后清掉。
  const clearCanonicalCaches=()=>{clearSliceCache();if(typeof SemanticOriginalWindows!=='undefined'&&typeof SemanticOriginalWindows.clearSliceCache==='function')SemanticOriginalWindows.clearSliceCache();};
  let canonicalCachePolicy;
  // The preparation has been through the library. What failed for a moment (a file that another program holds) does not wait for the
  // library to change; and whoever asked meanwhile does not wait for that.
  function preparationPassed(st,catalog){
    const left=catalog.some(sid=>{const mark=st.encoded.get(sid);return !!mark&&mark.tries<3&&!st.excluded.has(sid);});st.encode.done=!left;
    if(!left)return {again:false};
    return st.again?{again:true,delay:BACKGROUND_GAP_MS}:{again:true,delay:BACKGROUND_ENCODE_RETRY_MS,retryLater:true};
  }
  const attachmentField=/^attachments\.(\d+)\.extractedText$/;
  const hitAt=(row,value,at,width)=>{
    const start=rangeAt(row.ranges,at).from,end=rangeAt(row.ranges,at+width-1).to;if(!integer(start)||!integer(end))throw fail('shard_invalid');
    return {row:Object.freeze({...row,text:undefined,ranges:undefined,canonicalStart:undefined}),canonicalStart:row.canonicalStart,windowHash:digest({text:row.text,ranges:row.ranges}),at,width,start,end,epoch:value.epoch,sourceRevision:value.sourceRevision};
  };
  // What one question finds in one conversation, row after row: the four best messages.
  function matcher(asked,value){
    const best=[];let message=null;
    // A short word or a code that ends where a piece ends may go on in the next one. The next piece repeats it with its
    // surroundings and decides; without a next piece it did end there.
    const nothingOpen=()=>({words:[],phrase:null,near:null});
    const settle=()=>{const {words,phrase,near}=message.open;for(const word of words)message.found.add(word);message.exact||=phrase;message.near||=near;message.open=nothingOpen();};
    const finish=()=>{
      if(!message)return;settle();const tier=SearchWords.tierOf(asked,message.exact,message.found);
      if(tier>=0){const at=message.exact||message.near;best.push({...hitAt(at.row,value,at.at,at.width),tier,words:message.found.size,attachments:message.attachments,...(asked.codes.length?{entity:true}:{})});
        best.sort((a,b)=>a.tier-b.tier||b.words-a.words||b.row.messageOrdinal-a.row.messageOrdinal);if(best.length>4)best.length=4;}
      message=null;
    };
    const visit=row=>{
      if(message?.ordinal!==row.messageOrdinal){finish();message={ordinal:row.messageOrdinal,source:row.source,found:new Set(),open:nothingOpen(),exact:null,near:null,nearWords:0,attachments:false};}
      else if(message.source!==row.source){settle();message.source=row.source;}
      message.open=nothingOpen();
      const phrase=SearchWords.phraseAt(asked,row.text,row.canonicalStart>0),here=[];
      for(const word of asked.words){
        const at=SearchWords.wordAt(row.text,word,asked.identify,row.canonicalStart>0);if(at<0)continue;
        if((word.whole||word.code)&&at+word.text.length===row.text.length){message.open.words.push(word);message.open.near={row,at,width:word.text.length};continue;}
        here.push({at,word});message.found.add(word);
      }
      if((phrase||here.length||message.open.near)&&attachmentField.test(row.source))message.attachments=true;
      if(phrase){const place={row,at:phrase.at,inside:phrase.inside,width:asked.phrase.length};if(asked.codes.length&&place.at+place.width===row.text.length)message.open.phrase=place;else if(!message.exact||message.exact.inside&&!place.inside)message.exact=place;}
      if(here.length>message.nearWords){message.nearWords=here.length;message.near={row,at:here[0].at,width:here[0].word.text.length};}
    };
    return {best,visit,finish};
  }
  // The hints in the order that the caller wants (13as: a question about a code), and only those that he wants. He gets ids and numbers of words, no text.
  // reached: what was searched and is no literal hit.
  function hintsInOrder({some,literal},pick,searched){
    if(!pick)return some;const own=new Set(literal.map(part=>part.sid)),texts=new Map(some.map(part=>[part.sid,part]));
    return pick({some:some.map(part=>({sid:part.sid,words:part.best[0].words})),reached:searched().filter(sid=>!own.has(sid))}).map(sid=>texts.get(sid));
  }
  const planOf=query=>{const asked=SearchWords.plan(query,typeof SemanticRetrieval!=='undefined'?SemanticRetrieval.structuredIds:undefined);return asked.phrase.length&&asked.phrase.length<=OVERLAP?asked:null;};
  // Searches at the same time read the index once. Who needs a piece that is being read, or that another one still has in hand,
  // gets that one; when the last of them is done with it, it is gone. A piece says nothing about rights: whether an asker may
  // see the conversation, he finds out for himself before he asks. The reading belongs to none of them (its context is that of
  // the program), so one who stops does not stop the others, and a failure reaches each of them once. A piece that was asked
  // for before the index changed is not handed to anyone who comes after the change (stamp; null: it is just being changed).
  function sharedPieces(stamp){
    const inHand=new Map();
    async function together(sid,name,load,use){
      const key=sid+'/'+name,now=stamp();let piece=inHand.get(key);
      if(!piece||now===null||piece.stamp!==now){piece={sid,stamp:now,askers:0,value:BACKGROUND_ROOT.runInAsyncScope(load)};inHand.set(key,piece);}
      piece.askers++;
      try{return await use(await piece.value);}finally{if(!--piece.askers&&inHand.get(key)===piece)inHand.delete(key);}
    }
    return {inHand,together};
  }
  function create(host){
    if(!host||['validSessionId','root','enabled','writeJson','catalog','epoch','scan','scope','authorize','assertAuthorized','project','assertScope','sourceSequence','noise','terms'].some(name=>typeof host[name]!=='function'))throw fail('host_invalid');
    const searchProofs=new WeakMap();
    const canonical=id;const valid=value=>canonical(value)&&host.validSessionId(value)===value;
    const attachmentSource=host.attachmentSource;
    const attachmentBudget=()=>({refs:ATTACHMENT_REFS_PER_SESSION,docs:ATTACHMENT_DOCS_PER_SESSION});
    function attachmentCandidates(row,budget){
      if(!attachmentSource||!Array.isArray(row.attachments)||!budget.refs)return [];
      const candidates=[];
      for(const [index,reference] of row.attachments.slice(0,Math.min(budget.refs,ATTACHMENT_REFS_PER_MESSAGE)).entries()){
        budget.refs--;
        if(attachmentSource.isDocument(reference)){
          if(!budget.docs)continue;
          budget.docs--;
        }
        candidates.push([index,reference]);
      }
      return candidates;
    }
    async function selectedAttachments(candidates){
      const selected=[];
      for(const [index,reference] of candidates)selected[index]=await attachmentSource.select(reference);
      return selected;
    }
    function attachmentWitness(){
      const digest=c.createHash('sha256');
      return {
        add:(ordinal,selected)=>{if(selected.length)digest.update(JSON.stringify([ordinal,selected.map(value=>value?.revision??null)])+'\n');},
        finish:()=>digest.digest('hex'),
      };
    }
    async function extractedSources(row,selected,deferred=()=>{}){
      const parts=[];
      for(const [index,source] of selected.entries()){
        if(!source)continue;
        const attachment=row.attachments[index],result=await attachmentSource.read(attachment,source);
        if(result?.deferred===true)deferred();
        const text=result?.text;
        if(typeof text!=='string')continue;
        const revalidate=async()=>(await attachmentSource.select(attachment))?.revision===source.revision;
        parts.push({field:'attachments.'+index+'.extractedText',text,revision:digest([source.revision,text]),revalidate});
      }
      return parts;
    }
    // Only authenticated/readable manifest plaintext with invalid JSON can be
    // rebuilt as a missing derived pointer. A private symbol cannot be forged
    // by valid JSON and never softens key, schema, namespace or shard failures.
    const malformedManifest=Symbol('malformed-derived-manifest');
    let chain=Promise.resolve(),maintenanceChain=chain,paused=false,maintenancePaused=false,building=false,mutationSerial=0,mutationActive=0;const preparationProgress=new Map();
    const maintenanceCancellations=new WeakSet();
    // 151 阶段 4A:后台建索引的「提交」(写 manifest 并换掉旧 shard、清已删会话、写向量文件)与搜索互斥。搜索从读 manifest
    // 到披露前出口复核期间持读租约(beginRead);后台提交先等所有读租约放掉,读租约遇到进行中的后台提交就等它做完再拿。
    // 请求自己驱动的建索引(prepare/step,调用方在读租约之外调用)不经这里;读租约内没有一处会等 run 链,所以不会互等。
    // 关键词首屏(预览)请求持「优先」读租约:它在读的时候后台在会话之间停下来(正在建的那一条照常建完),首屏不与后台抢。
    // 4A 复审 F5:等在后台提交后面的读者(readersWaiting)也算在读 —— 提交一个接一个时不让首屏一直排在后面;优先租约放掉的时刻
    // 记下来,之后 1.5 s 内后台不起新片(首屏一发接一发时不插进来)。
    let readers=0,priorityReaders=0,readersWaiting=0,lastPriorityRelease=0,backgroundCommit=null,readerWaiters=[],priorityWaiters=[];
    async function beginRead(options={}){const priority=options.priority===true;if(backgroundCommit){readersWaiting++;try{while(backgroundCommit)await backgroundCommit;}finally{readersWaiting--;}}readers++;if(priority)priorityReaders++;let released=false;
      return ()=>{if(released)return;released=true;readers--;if(priority&&--priorityReaders===0){lastPriorityRelease=Date.now();const waiting=priorityWaiters;priorityWaiters=[];for(const resolve of waiting)resolve();}if(readers)return;const list=readerWaiters;readerWaiters=[];for(const resolve of list)resolve();wakeBackground();};}
    // yieldIf:等读者期间若它变真(有删除排着队、回合开始了),不再等、交回 EXCLUSIVE_YIELDED,调用方放弃这批提交。
    async function exclusive(work,yieldIf=null){for(;;){if(yieldIf&&yieldIf())return EXCLUSIVE_YIELDED;if(backgroundCommit){await backgroundCommit;continue;}
        if(readersWaiting>0){await pauseBriefly(1);continue;}if(readers>0){await new Promise(resolve=>{readerWaiters.push(resolve);if(yieldIf)pauseBriefly(25).then(resolve);});continue;}break;}
      let release;backgroundCommit=new Promise(resolve=>{release=resolve;});try{return await work();}finally{backgroundCommit=null;release();}}
    // 150 S14 / 3.3:每条会话一份 vectors.json(与 shard 同一个 WorkDataStore 载体)。形状、内存账与排名在 13ao;删会话只清这一条,
    // 撤销、暂停、维护、换模型、关语义整份清空,下次按需回读。读不出(坏件、旧形状)一律当「没有」,由后台重编或换算。
    const vectorStoreEnabled=host.vectors===true,questions=new Map();
    const passageFile=async sid=>{try{return await read(sid,VECTOR_FILE,VECTOR_BYTES);}catch(error){if(error?.code==='session_fulltext.paused')throw error;return null;}};
    const passages=SessionPassages.store({read:passageFile,setTimer:typeof setTimeout==='function'?setTimeout:null,clearTimer:typeof clearTimeout==='function'?clearTimeout:null});
    const clearPassages=()=>{passages.clear();questions.clear();backgroundState.fresh.clear();};
    const spaceOf=model=>(typeof SemanticRetrieval==='undefined'?null:SemanticRetrieval.vectorSpaceFor?.(model))||model;
    const recentFirst=async ids=>typeof host.recentFirst==='function'?host.recentFirst(ids):ids;
    let invalidatesQueued=0;
    async function vectorFileExists(sid){try{return (await io.lstat(pathFor(sid,VECTOR_FILE))).isFile();}catch(error){if(['ENOENT','ENOTDIR'].includes(error?.code))return false;throw error;}}
    function* windowsOf(sid,row){const windowHash=digest({text:row.text,ranges:row.ranges});for(const {at,next}of semanticWindows(row.text)){const start=rangeAt(row.ranges,at).from,end=rangeAt(row.ranges,next-1).to;yield {key:windowVectorKey(sid,row.messageOrdinal,row.source,row.contentRevision,row.canonicalStart,at,start,end,windowHash),at,next,start,end};}}
    // Name and summary of a conversation are passages of their own, with their text as the key.
    function* headWindows(sid,heads){for(const [field,text]of heads)for(const {at,next}of semanticWindows(text))yield {key:hash(JSON.stringify(['head-window-v1',sid,field,at,next,hash(text)])),field,text:text.slice(at,next)};}
    // 4A 复审 F2:按新一代窗口键裁剪向量文件;读不出(坏件、缺钥匙)就整份删掉,裁空也删。
    async function pruneVectors(sid,keep,policy){
      // The text is new, so the conversation is not prepared any more. Remembered, not written: a text index must not fail over the numbers.
      passages.evict(sid);backgroundState.fresh.delete(sid);backgroundState.encoded.set(sid,{tries:1});let value;try{value=await read(sid,VECTOR_FILE,VECTOR_BYTES);}catch(error){if(error?.code==='session_fulltext.paused')throw error;value=undefined;}
      if(value===null)return;const entry=SessionPassages.unpack(value,sid,value?.space),rows=entry?SessionPassages.rowsOf(entry):SessionPassages.rowsOfOldFile(value,sid,value?.space);
      // What was said in a message that is gone or has changed must not stay behind as numbers. Name and summary are compared
      // when the conversation is prepared again.
      const kept=rows.filter(row=>keep.has(row.key)||row.mark&SessionPassages.HEAD);
      if(!kept.length){await removeOwned(sid,[VECTOR_FILE]);return;}
      if(entry&&kept.length===rows.length)return;
      await write(sid,VECTOR_FILE,SessionPassages.pack(kept,{sessionId:sid,space:value.space,basis:entry?.basis||'0'.repeat(64),complete:false}),VECTOR_BYTES,policy);
    }
    const beginMutation=()=>{mutationSerial++;mutationActive++;return()=>{mutationActive--;mutationSerial++;};};
    const mutationState=()=>({serial:mutationSerial,active:mutationActive});
    const run=work=>{
      const pending=chain.catch(()=>{}).then(work);
      chain=pending;
      // A deliberately cancelled index request has settled its maintenance
      // obligation. Keep its original rejection for the request itself.
      maintenanceChain=pending.catch(error=>{if(!maintenanceCancellations.has(error))throw error;});
      void maintenanceChain.catch(()=>{});
      return pending;
    };
    const pathKey=value=>process.platform==='win32'?p.resolve(value).toLowerCase():p.resolve(value);
    // directoriesVerified:逐会话检索时第一个 shard 紧跟 manifest 读,中间只隔 manifest 的读取与解析那几次 await,目录链
    // (数据根/索引根/会话目录)刚由 manifest 那一次核过,这一个 shard 不再重核;其后的 shard 之间隔着整片的逐行处理,照旧逐个重核。
    // 每个 shard 自己的文件级核对(普通文件、非链接、nlink=1、尺寸)都做。150 S6:单 shard 会话(绝大多数)每发省 6 次 lstat/realpath。
    // 151 阶段 2F:目录链原来逐级 lstat+realpath(数据根、索引根、会话目录,每次 6 次调用)。逐级 lstat 照旧(由浅到深,
    // 不穿过任何没核过的链接/junction;ENOENT 视为无索引),realpath 只做最深一级:各级都是非链接目录时,最深一级
    // realpath===自身 当且仅当每一级祖先 realpath===自身(realpath 解析整条路径),所以拒绝的情形与修前逐级核对相同,
    // 错误码都是 owned_namespace_changed。某一级不存在时,先对已存在的最深一级做 realpath 再按「无索引」返回(修前在
    // 那之前已逐级 realpath 过它们)。每次 4 次调用。
    async function namespace(sid,name=null,max=null,directoriesVerified=false){
      const directories=directoriesVerified?[]:[host.root(),p.join(host.root(),'_fulltext-index-v1'),...(sid?[p.dirname(pathFor(sid,'manifest.json'))]:[])];
      const owned=async directory=>{if(directory&&pathKey(await io.realpath(directory))!==pathKey(directory))throw fail('owned_namespace_changed');};
      for(let level=0;level<directories.length;level++){const directory=directories[level];let stat;try{stat=await io.lstat(directory);}catch(error){if(error.code==='ENOENT'){await owned(directories[level-1]);return;}throw error;}
        if(!stat.isDirectory()||stat.isSymbolicLink())throw fail('owned_namespace_changed');
      }
      await owned(directories[directories.length-1]);
      if(name){let stat;try{stat=await io.lstat(pathFor(sid,name));}catch(error){if(error.code==='ENOENT')return;throw error;}
        if(!stat.isFile()||stat.isSymbolicLink()||stat.nlink!==1)throw fail('owned_namespace_changed');
        if(max!==null&&(!Number.isSafeInteger(stat.size)||stat.size>max*2+65536))throw fail('capacity');
      }
    }
    const pathFor=(sid,name)=>p.join(host.root(),'_fulltext-index-v1',...(sid?[sid]:[]),name);
    const storage=(sid,name,max=SHARD_BYTES,policy=undefined)=>WorkDataStore.createText({file:()=>pathFor(sid,name),purpose:'search-index',schema:SCHEMA,scopeId:'sessions',recordId:'fulltext-index:'+(sid?sid+':':'')+name.replace(/\.json$/,''),chunked:true,maxPlaintextBytes:max,keys:host.keys,enabled:policy===undefined?host.enabled:()=>policy,writeJson:host.writeJson});
    const read=async(sid,name,max,directoriesVerified=false)=>{try{await namespace(sid,name,max,directoriesVerified);const text=await storage(sid,name,max).read();if(Buffer.byteLength(text)>max)throw fail('capacity');let value;try{value=JSON.parse(text);}catch{if(sid&&name==='manifest.json')return malformedManifest;throw fail('record_invalid');}return value;}catch(error){if(error.code==='ENOENT')return null;throw error;}};
    const write=async(sid,name,value,max,policy=undefined,check=undefined)=>{if(sid!==null||name!=='state.json')await markBuilding();const text=JSON.stringify(value);if(Buffer.byteLength(text)>max)throw fail('capacity');if(policy!==undefined&&await host.enabled()!==policy)throw fail('policy_changed');await namespace(sid,name,max);check?.();await storage(sid,name,max,policy).write(text);};
    function manifest(value,sid){
      if(!value)return null;
      const shape=keys(value),legacy=shape==='attachments,chunks,epoch,generation,messages,schema,sessionId,shards,sourceRevision',obsolete=shape==='attachments,chunks,epoch,format,generation,messages,schema,sessionId,shards,sourceRevision'&&[1,2].includes(value.format),currentFields='attachments,chunks,epoch,format,generation,messages,normalizer,schema,sessionId,shards,sourceRevision';
      const attachmentFields='attachmentRevision,attachments,attachmentsIndexed,';
      const sharedFields='chunks,epoch,format,generation,messages,normalizer,schema,sessionId,shards,sourceRevision';
      const withAttachments=(shape===attachmentFields+sharedFields||shape===attachmentFields+'attachmentsRetryAt,'+sharedFields&&integer(value.attachmentsRetryAt))
        && typeof value.attachmentRevision==='string'&&HEX.test(value.attachmentRevision)&&integer(value.attachmentsIndexed)&&value.attachmentsIndexed<=value.attachments;
      const current=(shape===currentFields||withAttachments)&&value.format===FORMAT&&typeof value.normalizer==='string'&&value.normalizer.length>0&&value.normalizer.length<=512;
      if((!legacy&&!obsolete&&!current)||value.schema!==SCHEMA||value.sessionId!==sid||!HEX.test(value.epoch||'')||!HEX.test(value.sourceRevision||'')||!GEN.test(value.generation||'')
        ||!integer(value.messages)||!integer(value.attachments)||!integer(value.chunks)||!Array.isArray(value.shards)||value.shards.length>100000
        ||value.shards.some((row,n)=>keys(row)!=='ordinal,records,sha256'||row.ordinal!==n||!HEX.test(row.sha256||'')||!integer(row.records)||row.records===0||row.records>64))throw fail('manifest_invalid');
      return legacy?{...value,format:1}:value;
    }
    const compatible=value=>value?.format===FORMAT&&value.normalizer===NORMALIZER
      && (!attachmentSource||value.attachments===0||typeof value.attachmentRevision==='string');
    const attachmentRetryDue=value=>value?.attachmentsRetryAt>0&&value.attachmentsRetryAt<=Date.now();
    const currentManifest=async sid=>{const value=await read(sid,'manifest.json',MANIFEST_BYTES);return value===malformedManifest?value:manifest(value,sid);};
    const retired=async(sid,selected)=>{
      const current=await currentManifest(sid);if(!current||!compatible(current)||current.generation!==selected.generation)return true;
      return await host.epoch(sid)!==selected.epoch;
    };
    // 151 阶段 3F:state.json 只记「paused / building / idle」这一个落盘标记。修前每一发 step/prepare 都无条件先写
    // building、收尾再写 idle,冷起的运行时只做冷读与搜索也会把它重写一遍(加密档每次重封,大小不变、字节与 revision 变)。
    // 现在:①只在内容真变时才写——persistedPhase 记本实例确知的盘上值(undefined=不知道,null=文件不存在),
    // 不知道时先回读一次;回读失败(坏件、缺钥匙……)就当不知道,照修前直接写,错误面与修前相同。
    // ②盘上已确知是「未暂停」(idle/building)时,building 改为惰性:一次运行开始只记 buildingPending,直到第一处真正
    // 改动 owned 命名空间(写 shard/manifest、清会话目录)之前才落 building,所以落盘的 building 仍然先于任何改动;
    // 整发没有改动就不落。盘上不确知(文件不存在、读不出)或是 paused 时,照修前在运行开头就写 building
    // (写入授权失败照旧在读任何来源之前浮出)。
    // 写失败一律退回「不知道」,下一次照旧回读或重写。本命名空间只由本进程这一个实例写(第二个 serve 在恢复前被拒)。
    let persistedPhase,buildingPending=false;
    const savedPhase=saved=>{if(saved&&(keys(saved)!=='phase,schema'||saved.schema!==SCHEMA||!['paused','building','idle'].includes(saved.phase)))throw fail('state_invalid');return saved?saved.phase:null;};
    // 读出的载体形态(密封/明文)与当前策略不符时也当「不知道」:读取器两种都收,但修前每发都会按当前策略重写,
    // 明文 state 在加密档下会被重封、密封 state 在关闭档下会以 downgrade_refused 拒绝 —— 这两条照修前走写入路径。
    const stateCarrierSealed=async()=>{const handle=await io.open(pathFor(null,'state.json'),'r');try{const head=Buffer.alloc(256),{bytesRead}=await handle.read(head,0,head.length,0);return /^\{[^\n]*"workData"\s*:\s*3\b/.test(head.subarray(0,bytesRead).toString('utf8'));}finally{await handle.close();}};
    const knownPhase=async()=>{if(persistedPhase===undefined){try{const phase=savedPhase(await read(null,'state.json',1024));persistedPhase=phase===null||await stateCarrierSealed()===(await host.enabled()===true)?phase:undefined;}catch{persistedPhase=undefined;}}return persistedPhase;};
    const state=async phase=>{
      if(phase!=='building')buildingPending=false;
      if(await knownPhase()===phase)return;
      persistedPhase=undefined;await write(null,'state.json',{schema:SCHEMA,phase},1024);persistedPhase=phase;
    };
    const beginBuilding=async()=>{buildingPending=false;const known=await knownPhase();if(known==='idle'||known==='building'){buildingPending=true;return;}await state('building');};
    const markBuilding=async()=>{if(!buildingPending)return;buildingPending=false;await state('building');};
    const isPaused=()=>paused||maintenancePaused;
    const checkPaused=()=>{
      if(!isPaused())return;
      const error=fail('paused');
      if(maintenancePaused)maintenanceCancellations.add(error);
      throw error;
    };
    async function removeOwned(sid,names,check=()=>{}){for(const name of names){check();try{await io.unlink(pathFor(sid,name));}catch(error){if(error.code!=='ENOENT')throw error;}}}
    async function ownedNames(sid,check=()=>{}){
      if(!valid(sid))throw fail('session_invalid');await namespace(sid);const directory=p.dirname(pathFor(sid,'manifest.json'));let names;
      try{names=await io.readdir(directory);}catch(error){if(error.code==='ENOENT')return null;throw error;}
      if(names.length>100000||names.some(name=>name!=='manifest.json'&&name!==VECTOR_FILE&&!/^[a-f0-9]{32}\.(?:0|[1-9][0-9]*)\.json$/.test(name)))throw fail('owned_namespace_changed');
      for(const name of names){check();const stat=await io.lstat(p.join(directory,name));if(!stat.isFile()||stat.isSymbolicLink()||stat.nlink!==1)throw fail('owned_namespace_changed');}
      return names;
    }
    async function purge(sid,check=()=>{}){
      check();const names=await ownedNames(sid,check);if(names===null)return;await markBuilding();check();const directory=p.dirname(pathFor(sid,'manifest.json'));
      // Retire the selected generation only after validating the entire owned
      // namespace, before any immutable shard can disappear beneath its pointer.
      const finish=beginMutation();try{if(names.includes('manifest.json'))await removeOwned(sid,['manifest.json'],check);
      await removeOwned(sid,names.filter(name=>name!=='manifest.json'),check);check();await io.rmdir(directory);}finally{finish();}
    }
    async function purgeMissing(catalog,check=()=>{}){
      let names;try{names=await io.readdir(pathFor(null,''),{withFileTypes:true});}catch(error){if(error.code==='ENOENT')return;throw error;}
      for(const name of names){check();if(name.name==='state.json'&&name.isFile()&&!name.isSymbolicLink())continue;if(!name.isDirectory()||name.isSymbolicLink()||!valid(name.name))throw fail('owned_namespace_changed');if(!catalog.includes(name.name))await purge(name.name,check);}
    }
    // Copy/restore can change inode and timestamps without changing the source.
    // Only a verified full source scan can rebind an old generation to a new epoch.
    async function reusableShards(sid,prior,check){
      let chunks=0;
      for(const ref of prior.shards){
        check();
        const shard=await read(sid,prior.generation+'.'+ref.ordinal+'.json',SHARD_BYTES);
        if(!shard||shard.schema!==SCHEMA||shard.sessionId!==sid||shard.generation!==prior.generation||
           shard.ordinal!==ref.ordinal||!Array.isArray(shard.rows)||shard.rows.length!==ref.records||
           hash(JSON.stringify(shard))!==ref.sha256)return false;
        chunks+=shard.rows.length;
      }
      return chunks===prior.chunks;
    }
    async function build(sid,check=checkPaused,options={}){
      check();const before=await host.epoch(sid);if(!HEX.test(before||''))return false;
      const prior=await currentManifest(sid);
      if(prior?.epoch===before&&compatible(prior)&&(!attachmentSource||prior.attachments===0))return false;
      // Validate every old owned name before building. Keep the bad pointer and
      // all old bytes until a completely verified new generation is published.
      const stale=prior===malformedManifest?await ownedNames(sid,check):null;
      const identities=new Set(),previewAttachments=attachmentWitness(),previewBudget=attachmentBudget(),policy=await host.enabled();
      // 4A 复审 F2:这条会话已有向量文件时,记下新一代全部窗口的向量键;提交时同一 exclusive 里把向量文件裁到只剩这些键
      // (改掉/删掉的消息的向量不留盘),裁空就删文件。
      const vectorKeys=vectorStoreEnabled&&await vectorFileExists(sid)?new Set():null;
      if(canonicalCachePolicy!==undefined&&canonicalCachePolicy!==policy)clearCanonicalCaches();canonicalCachePolicy=policy;
      const preview=await host.scan(sid,async(row,ordinal)=>{
        check();if(typeof row?.id==='string'&&/^[A-Za-z0-9_.:-]{1,256}$/.test(row.id)){if(identities.has(row.id))throw fail('message_owner_ambiguous');identities.add(row.id);}
        if(!host.noise(row))previewAttachments.add(ordinal,await selectedAttachments(attachmentCandidates(row,previewBudget)));
      },{check});
      const attachmentRevision=previewAttachments.finish();
      if(!preview||preview.epoch!==before||!HEX.test(preview.revision||'')||typeof preview.requiresEncryption!=='boolean'||typeof policy!=='boolean')throw fail('source_invalid');
      if(preview.requiresEncryption&&policy!==true)throw fail('source_policy_conflict');
      if(await host.epoch(sid)!==before)throw fail('source_changed');
      if(prior?.epoch===before&&compatible(prior)&&prior.attachmentRevision===attachmentRevision&&!attachmentRetryDue(prior))return false;
      if(prior&&compatible(prior)&&prior.epoch!==before&&prior.attachments===0&&prior.messages===preview.count&&
         prior.sourceRevision===preview.revision&&await reusableShards(sid,prior,check)){
        const commit=async()=>{
          check();
          if(options.background)await backgroundRevoked();
          if(await host.epoch(sid)!==before)throw fail('source_changed');
          const finish=beginMutation();
          try{await write(sid,'manifest.json',{...prior,epoch:before},MANIFEST_BYTES,policy,check);}
          finally{finish();}
        };
        if(options.deferCommit){options.deferCommit({commit,abort:async()=>{}});return 'deferred';}
        if(options.background)await exclusive(commit);else await commit();
        return true;
      }
      const generation=c.randomBytes(16).toString('hex'),shards=[],owned=[],observedAttachments=attachmentWitness(),buildBudget=attachmentBudget();
      let rows=[],bytes=0,messages=0,attachments=0,attachmentsIndexed=0,attachmentsDeferred=false,chunks=0,turn=0,turnBasis='legacy-inferred',committed=false,deferred=false,sliceYieldAt=Date.now()+16;
      const flush=async()=>{if(!rows.length)return;check();const ordinal=shards.length,name=generation+'.'+ordinal+'.json',value={schema:SCHEMA,sessionId:sid,generation,ordinal,rows},text=JSON.stringify(value);if(Buffer.byteLength(text)>SHARD_BYTES)throw fail('capacity');
        owned.push(name);await write(sid,name,value,SHARD_BYTES,policy);shards.push({ordinal,sha256:hash(text),records:rows.length});rows=[];bytes=0;};
      try{
        const proof=await host.scan(sid,async(row,ordinal)=>{
          check();if(!integer(ordinal)||!row||typeof row!=='object')throw fail('source_invalid');
          if(row.role==='user'){turn=Number.isSafeInteger(row.turnSeq)&&row.turnSeq>0?row.turnSeq:turn+1;turnBasis=Number.isSafeInteger(row.turnSeq)&&row.turnSeq>0?'explicit':'legacy-inferred';}
          const explicit=row.turnSeq??row.turnSummary?.turnSeq;if(Number.isSafeInteger(explicit)&&explicit>=0){turn=explicit;turnBasis='explicit';}
          messages++;attachments+=Array.isArray(row.attachments)?row.attachments.length:0;if(host.noise(row))return;
          const intrinsic=typeof row.id==='string'&&/^[A-Za-z0-9_.:-]{1,256}$/.test(row.id),messageId=intrinsic?row.id:'legacy-ordinal:'+ordinal,contentRevision=digest(row);let chunkOrdinal=0;
          const selected=await selectedAttachments(attachmentCandidates(row,buildBudget));
          observedAttachments.add(ordinal,selected);
          if(selected.length)check();
          const extracted=await extractedSources(row,selected,()=>{attachmentsDeferred=true;});
          attachmentsIndexed+=extracted.length;
          for(const source of [...sources(row),...extracted]){
            const revision=source.revision?digest([contentRevision,source.revision]):contentRevision;
            for(const chunk of slices(source.text)){
              // 150 S5:大正文按时间片让出事件循环(只改何时继续,不改切出什么);让出回来先 check(),撤权、暂停与取消照常截住。
              if(Date.now()>=sliceYieldAt){
                // 4A 三审 (b):后台建索引时宿主在忙(回合/代理在跑),每 8 ms 计算让出 25 ms,主线程只占约四分之一。
                const paced=options.background&&!backgroundState.urgent&&hostBusy();if(paced)await pauseBriefly(BACKGROUND_BUSY_YIELD_MS);else await new Promise(resolve=>typeof setImmediate==='function'?setImmediate(resolve):resolve());sliceYieldAt=Date.now()+(paced?8:16);}
              check();const entry={sessionId:sid,turnSeq:turn,turnSeqBasis:turnBasis,messageId,messageIdBasis:intrinsic?'intrinsic':'physical-ordinal',contentRevision:revision,chunkOrdinal:chunkOrdinal++,messageOrdinal:ordinal,source:source.field,coordinate:'utf16',start:chunk.start,end:chunk.end,canonicalStart:chunk.canonicalStart,text:chunk.text,ranges:chunk.ranges};
              if(vectorKeys)for(const window of windowsOf(sid,entry))vectorKeys.add(window.key);
              const size=Buffer.byteLength(JSON.stringify(entry));if(bytes+size>SHARD_BYTES-4096||rows.length>=64)await flush();rows.push(entry);bytes+=size;chunks++;
            }
          }
        },{check});
        await flush();check();if(!proof||proof.epoch!==before||!HEX.test(proof.revision||'')||proof.count!==messages||proof.revision!==preview.revision||proof.requiresEncryption!==preview.requiresEncryption
          ||observedAttachments.finish()!==attachmentRevision||await host.epoch(sid)!==before)throw fail('source_changed');
        const value={schema:SCHEMA,format:FORMAT,normalizer:NORMALIZER,sessionId:sid,epoch:before,sourceRevision:proof.revision,generation,messages,attachments,chunks,shards,
          ...(attachmentSource&&attachments?{attachmentRevision,attachmentsIndexed,...(attachmentsDeferred?{attachmentsRetryAt:Date.now()+30000}:{})}:{})};
        // 151 阶段 4A:后台建索引的提交与搜索的读租约互斥;等租约期间正文可能变了,拿到提交权后再核一次 epoch。
        // 后台的提交可以攒批(deferCommit):建好的 shard 先留着,等一个没有读租约的空档,在一次 exclusive 里把攒下的提交一并做完
        // —— 前端连续轮询时空档很短,逐条等空档会让后台一轮只提交一两条。提交时只再核暂停/撤权与 epoch(会话预算不再计时)。
        const commitCheck=options.deferCommit?checkPaused:check;
        const commit=async()=>{if(options.background){commitCheck();await backgroundRevoked();if(await host.epoch(sid)!==before)throw fail('source_changed');}
          const finish=beginMutation();try{await write(sid,'manifest.json',value,MANIFEST_BYTES,policy,commitCheck);committed=true;}finally{finish();}
          if(prior===malformedManifest)await removeOwned(sid,stale.filter(name=>name!=='manifest.json'&&name!==VECTOR_FILE));
          else if(prior)await removeOwned(sid,prior.shards.map(row=>prior.generation+'.'+row.ordinal+'.json'));
          /* the text is there now: what failed without it does not count */if(vectorKeys)await pruneVectors(sid,vectorKeys,policy);else backgroundState.encoded.delete(sid);};
        if(typeof options.deferCommit==='function'){deferred=true;options.deferCommit({commit,abort:async()=>{if(!committed)await removeOwned(sid,owned);}});return 'deferred';}
        if(options.background)await exclusive(commit);else await commit();
        return true;
      }finally{if(!committed&&!deferred)await removeOwned(sid,owned);}
    }
    // 150 S6:覆盖率要证明「选中的 manifest 仍对应当前提交的正文」,修前每一发搜索都把【没有命中】的会话正文整份重扫一遍。
    // 同一发里已有 reuse(命中回读时顺带证明过的那几条);这里把证明跨请求留住,判据与 reuse 完全相同:同一 generation、
    // 同一 epoch(会话头原文哈希 + 正文 stat 戳,本 scope 刚授权时现读)、同一 sourceRevision、进程内 sequence 未变、无附件。
    // 任一不符就照旧重扫。只存计数,不存正文。
    const coverageProofs=new Map();
    // 150 S6:同一发搜索里 manifest 原来读三遍(检索、覆盖率、revalidate)。索引只由本进程这一个实例写(owned namespace,
    // 第二个 serve 实例在恢复前被拒),每次写 manifest/清会话都经 beginMutation 推 mutationSerial —— 自检索起计数没动、
    // 也没有在飞的写,就沿用检索那一刻读到的 manifest;动过就照旧重读。
    const indexUnchanged=since=>!!since&&since.active===0&&mutationActive===0&&!maintenancePaused&&mutationSerial===since.serial;
    // Who needs the proof of a conversation that another search is proving at this moment waits for it. If none comes of it (the
    // other one was stopped, or had no time left), he makes his own.
    const proving=new Map();
    const rememberCoverage=(sid,proof)=>{coverageProofs.delete(sid);coverageProofs.set(sid,Object.freeze(proof));while(coverageProofs.size>65536)coverageProofs.delete(coverageProofs.keys().next().value);};
    async function rawCoverage(visibility=null,options={}){
      const check=typeof options.check==='function'?options.check:()=>{};check();
      const catalog=await host.catalog();if(!Array.isArray(catalog)||catalog.some(sid=>!valid(sid))||new Set(catalog).size!==catalog.length)throw fail('catalog_invalid');
      let complete=0,pending=0,attachmentSources=0,unverifiedMessages=0,unproven=0;const noTime=Object.freeze({});const pendingIds=options.pendingIds instanceof Set?options.pendingIds:null,markPending=(sid,again=false)=>{pending++;pendingIds?.add(sid);if(again)options.rereading?.add(sid);};const visit=async sid=>{check();if(visibility){const already=typeof host.authorizedEpoch==='function'&&host.assertAuthorized(sid,visibility.context,visibility.access)===true;if(!already&&await host.authorize(sid,visibility.context,visibility.access)!==true)return;visibility.seen.add(sid);}check();const sequence=host.sourceSequence(sid);/* time ran out before it was read: not asked for its state either */if(options.unread?.has(sid)){visibility?.sequences.set(sid,sequence);return;}const value=options.manifests?.has(sid)&&indexUnchanged(options.mutation)?options.manifests.get(sid):await currentManifest(sid);check();options.observed?.set(sid,value?.generation||null);const authorized=visibility&&typeof host.authorizedEpoch==='function'?host.authorizedEpoch(sid,visibility.context,visibility.access):null;
      const proven=()=>{const known=options.reuse?.get(sid)||coverageProofs.get(sid);return known&&value&&compatible(value)&&value.attachments===0&&known.generation===value.generation&&known.epoch===value.epoch&&known.revision===value.sourceRevision&&known.sequence===sequence&&authorized===value.epoch?known:null;};
      let reused=proven();while(!reused&&authorized&&authorized===value?.epoch&&proving.has(sid)&&Date.now()<(options.proveUntil??Infinity)){await (typeof setTimeout==='function'?Promise.race([proving.get(sid),pauseBriefly(50)]):proving.get(sid));check();reused=proven();}
      if(value&&compatible(value)&&value.messages===0&&value.attachments===0&&value.chunks===0&&Array.isArray(value.shards)&&value.shards.length===0&&visibility&&typeof host.authorizedEmpty==='function'&&host.authorizedEmpty(sid,visibility.context,visibility.access)===true&&authorized===value.epoch){complete++;}
      else if(reused){complete++;unverifiedMessages+=reused.unverified;}
      else if(value&&compatible(value)){
        let made;if(value.attachments===0&&!proving.has(sid))proving.set(sid,new Promise(resolve=>{made=resolve;}));try{
        // Unknown/non-text array members are still unverified. Read the actual
        // committed stream and bind the count to this selected source revision.
        let unsupported=0;
        const witness=attachmentWitness(),budget=attachmentBudget();
        const proof=await host.scan(sid,async(row,ordinal)=>{
          if(host.noise(row))return;
          if(inspectSources(row).unverified)unsupported++;
          if(value.attachmentRevision)witness.add(ordinal,await selectedAttachments(attachmentCandidates(row,budget)));
        },{check:()=>{check();if(Date.now()>=(options.proveUntil??Infinity))throw noTime;}}).catch(error=>{if(error!==noTime)throw error;return noTime;});
        // A search must not lose its hits over this. What was not looked at is counted, and nobody says that everything was.
        if(proof===noTime){if(await host.epoch(sid)===value.epoch){complete++;unproven++;}else markPending(sid,true);}
        else if(!proof||sequence!==host.sourceSequence(sid))throw fail('source_changed');
        else if(proof.epoch!==value.epoch)markPending(sid,true);
        else if(proof.revision!==value.sourceRevision)throw fail('source_changed');
        else if(value.attachmentRevision&&(value.attachmentRevision!==witness.finish()||attachmentRetryDue(value)))markPending(sid,true);
        else{complete++;attachmentSources+=value.attachments-(value.attachmentsIndexed||0);unverifiedMessages+=unsupported;if(value.attachments===0)rememberCoverage(sid,{generation:value.generation,epoch:proof.epoch,revision:proof.revision,sequence,unverified:unsupported});}
        }finally{if(made){proving.delete(sid);made();}}
      }else markPending(sid);if(visibility){if(sequence!==host.sourceSequence(sid))throw fail('source_changed');visibility.sequences.set(sid,sequence);}};
      check();{const visited=await orderedPool(catalog,visit);const failure=poolFailure(visited.settled,options.timeout);if(failure)throw failure;}
      return {phase:isPaused()?'paused':building?'building':'idle',sessions:visibility?visibility.seen.size:catalog.length,indexedSessions:complete,pendingSessions:pending,complete:pending===0&&attachmentSources===0&&unverifiedMessages===0&&!unproven,...(unproven?{unprovenSessions:unproven}:{}),messages:{unverifiedText:unverifiedMessages},attachments:{unverifiedFullText:attachmentSources},coverageUnit:'committed-display-message-sources',fullTextSampling:false,...(backgroundState.started?{background:backgroundStatus()}:{})};
    }
    async function coverage(context,options={}){
      const observed=await host.scope(context);if(keys(observed)!=='revision,scopeId'||typeof observed.scopeId!=='string'||!observed.scopeId.length||observed.scopeId.length>160||typeof observed.revision!=='string'||!HEX.test(observed.revision))throw fail('scope_invalid');const access=Object.freeze(clone(observed));
      const seen=new Set(),sequences=new Map(),value=await rawCoverage({context,access,seen,sequences},options);
      if(host.assertScope(context,access)!==true||[...seen].some(sid=>host.assertAuthorized(sid,context,access)!==true||host.sourceSequence(sid)!==sequences.get(sid)))throw fail('disclosure_changed');
      return value;
    }
    const step=(limit=1,context)=>run(async()=>{
      if(isPaused())return coverage(context);building=true;
      try{await beginBuilding();const catalog=await host.catalog();if(!Array.isArray(catalog)||catalog.some(sid=>!valid(sid))||new Set(catalog).size!==catalog.length)throw fail('catalog_invalid');await purgeMissing(catalog);let built=0;for(const sid of catalog){checkPaused();if(await build(sid)&&++built>=Math.min(16,Math.max(1,limit)))break;}
      }catch(error){if(error.code!=='session_fulltext.paused')throw error;}
      finally{building=false;await state(paused?'paused':'idle');}
      return coverage(context);
    });
    // The private production preparation path walks each catalog entry once.
    // Public step retains its bounded <=16 contract and original coverage result.
    const prepare=(context,options={})=>run(async()=>{
      options.check?.();if(isPaused())return coverage(context,options);
      const observed=await host.scope(context);if(keys(observed)!=='revision,scopeId'||typeof observed.scopeId!=='string'||!observed.scopeId.length||observed.scopeId.length>160||typeof observed.revision!=='string'||!HEX.test(observed.revision))throw fail('scope_invalid');const access=Object.freeze(clone(observed));
      const assertAccess=()=>{if(host.assertScope(context,access)!==true)throw fail('disclosure_changed');};
      const preparationKey=options.preparationKey??access.scopeId;
      const finish=async()=>{assertAccess();const value=await coverage(context,options);assertAccess();return value;};
      if(isPaused())return options.incremental?{done:false}:finish();
      if(options.incremental===true){const catalog=await host.catalog(),prior=preparationProgress.get(preparationKey);options.check?.();assertAccess();if(Array.isArray(catalog)&&prior?.signature===hash(JSON.stringify(catalog))&&prior.next>=catalog.length)return {done:true};}
      let singleSid=null,buildingSid=null;const check=()=>{checkPaused();assertAccess();const sid=singleSid||buildingSid;if(sid&&host.assertAuthorized(sid,context,access)!==true)throw fail('disclosure_changed');options.check?.();};
      check();building=true;let failed=false,failure;
      try{
        await beginBuilding();check();const catalog=await host.catalog();check();if(!Array.isArray(catalog)||catalog.some(sid=>!valid(sid))||new Set(catalog).size!==catalog.length)throw fail('catalog_invalid');
        const authorized=async sid=>typeof host.authorizedEpoch==='function'&&host.assertAuthorized(sid,context,access)===true||await host.authorize(sid,context,access)===true;
        if(options.incremental===true){const signature=hash(JSON.stringify(catalog)),prior=preparationProgress.get(preparationKey),progress=prior?.signature===signature?prior:{signature,next:0};preparationProgress.set(preparationKey,progress);while(preparationProgress.size>32)preparationProgress.delete(preparationProgress.keys().next().value);
          // 150 S6:线程搜索原来每发只建 16 个会话,随后对全库复核,建完 N 个会话要 N/16 发。改为按时间片:每发至少推进 16 个
          // (修前的保证,负载下也不比修前少;显式传 options.sliceMs 时至少 1 个),之后片用完(默认 1.5 s)或到条数上限(256)才停;进度照旧只在一条会话建完后推进(失败的那条下一发重试)。
          const threadSlice=options.threadSearch===true,batchSize=threadSlice?256:64,sliceMs=Number.isFinite(options.sliceMs)?Math.max(0,options.sliceMs):threadSlice?PREPARE_SLICE_MS:Infinity,sliceEnd=Date.now()+sliceMs,minimum=threadSlice&&!Number.isFinite(options.sliceMs)?16:1;let advanced=0;
          const end=Math.min(catalog.length,progress.next+batchSize);for(;progress.next<end;){check();const sid=catalog[progress.next];if(await authorized(sid)){buildingSid=sid;check();if(await build(sid,check))options.onPrepared?.();check();buildingSid=null;}progress.next++;if(++advanced>=minimum&&Date.now()>=sliceEnd)break;}
        }else{if(options.single===true){if(catalog.length!==1||!await authorized(catalog[0]))throw fail('source_denied');singleSid=catalog[0];check();}
          else await purgeMissing(catalog,check);check();let visited=0;
          for(const sid of catalog){check();if(singleSid||await authorized(sid)){buildingSid=sid;check();await build(sid,check);check();buildingSid=null;}if(++visited%16===0){await require('node:timers/promises').setImmediate();check();}}}
      }catch(error){if(error?.code!=='session_fulltext.paused'){failed=true;failure=error;}}
      finally{building=false;}
      try{await state(paused?'paused':'idle');}catch(error){
        if(!failed)throw error;
        const own=(value,name)=>{if(value===null||typeof value!=='object'&&typeof value!=='function')return undefined;const field=Object.getOwnPropertyDescriptor(value,name);return field&&'value'in field?field.value:undefined;};
        const combined=new AggregateError([failure,error],'session_fulltext.prepare_cleanup_failed',{cause:failure});combined.code=own(failure,'code')??'session_fulltext.prepare_failed';combined.cleanupFailed=true;
        for(const name of ['apiCode','statusCode']){const value=own(failure,name);if(value!==undefined)combined[name]=value;}
        for(const name of ['helperMayStillRun','ownershipRetained','targetRetained'])if([failure,error].some(value=>own(value,name)===true))combined[name]=true;
        throw combined;
      }
      if(failed)throw failure;
      if(options.incremental===true){const progress=preparationProgress.get(preparationKey),catalog=await host.catalog();check();const done=!!progress&&progress.signature===hash(JSON.stringify(catalog))&&progress.next>=catalog.length;if(progress)progress.done=done;return {done};}
      return finish();
    });
    function resetPreparation(scopeId){preparationProgress.delete(scopeId);}
    function preparationComplete(scopeId){return preparationProgress.get(scopeId)?.done===true||backgroundComplete();}
    async function scopeAccess(context){
      const observed=await host.scope(context);
      if(keys(observed)!=='revision,scopeId'||typeof observed.scopeId!=='string'||!observed.scopeId.length||observed.scopeId.length>160||typeof observed.revision!=='string'||!HEX.test(observed.revision))throw fail('scope_invalid');
      return Object.freeze(clone(observed));
    }
    const authorizedNow=async(sid,context,access)=>typeof host.authorizedEpoch==='function'&&host.assertAuthorized(sid,context,access)===true||await host.authorize(sid,context,access)===true;
    const epochOf=async(sid,context,access)=>typeof host.authorizedEpoch==='function'?host.authorizedEpoch(sid,context,access):host.epoch(sid);
    const ROW_SOURCE=/^(?:content(?:\.\d+(?:\.text)?)?|blocks\.\d+(?:\.text)?|segments\.\d+\.text|attachments\.\d+\.(?:textPreview|transcript|ocrText|extractedText))$/;
    const {inHand,together}=sharedPieces(()=>mutationActive?null:mutationSerial);
    // The rows of one piece, each checked; null: it is not the piece that the manifest names.
    async function checkedRows(sid,value,ref){
      const shard=await read(sid,value.generation+'.'+ref.ordinal+'.json',SHARD_BYTES,ref.ordinal===0);
      if(!shard||hash(JSON.stringify(shard))!==ref.sha256||shard.schema!==SCHEMA||shard.sessionId!==sid||shard.generation!==value.generation||shard.ordinal!==ref.ordinal||!Array.isArray(shard.rows)||shard.rows.length!==ref.records)return null;
      for(const row of shard.rows){
        if(keys(row)!=='canonicalStart,chunkOrdinal,contentRevision,coordinate,end,messageId,messageIdBasis,messageOrdinal,ranges,sessionId,source,start,text,turnSeq,turnSeqBasis'||row.coordinate!=='utf16'||!['explicit','legacy-inferred'].includes(row.turnSeqBasis)||!['intrinsic','physical-ordinal'].includes(row.messageIdBasis)||!ROW_SOURCE.test(row.source)||row.sessionId!==sid||!integer(row.messageOrdinal)||!integer(row.turnSeq)||typeof row.messageId!=='string'||row.messageId.length>256||!HEX.test(row.contentRevision||'')||!integer(row.chunkOrdinal)||!integer(row.start)||!integer(row.end)||typeof row.text!=='string'||row.end<=row.start||!integer(row.canonicalStart)||!row.text.length||row.text.length>CHARS||!rangesValid(row))throw fail('shard_invalid');
      }
      return shard.rows;
    }
    // The stored rows of one conversation. They are shared: a visitor does not change them. false: a newer generation has replaced this one meanwhile.
    async function eachRow(sid,value,visit,check=()=>{}){
      for(const ref of value.shards){check();
        const intact=await together(sid,ref.sha256+value.generation+ref.ordinal,()=>checkedRows(sid,value,ref),rows=>{if(rows)for(const row of rows){check();visit(row);}return !!rows;});
        if(!intact){if(await retired(sid,value))return false;throw fail('shard_invalid');}
      }
      return true;
    }
    // Reads a conversation once and proves that every hit still stands where the index found it. The text that goes on from
    // here comes from the conversation itself, never from the index. onMessage(text, ordinal) sees each message as it is now.
    async function readHits(sid,hits,{check,sliceGeneration,onMessage,epoch=hits[0]?.epoch}){
      const withAttachments=!!attachmentSource&&hits.some(hit=>hit.attachments),budget=attachmentBudget();
      let turn=0,basis='legacy-inferred',unverified=0;const resolved=[];
      const proof=await host.scan(sid,async(row,ordinal)=>{
        if(row.role==='user'){const explicit=Number.isSafeInteger(row.turnSeq)&&row.turnSeq>0;turn=explicit?row.turnSeq:turn+1;basis=explicit?'explicit':'legacy-inferred';}
        const explicit=row.turnSeq??row.turnSummary?.turnSeq;if(Number.isSafeInteger(explicit)&&explicit>=0){turn=explicit;basis='explicit';}
        if(host.noise(row))return;
        const inspected=inspectSources(row),parts=inspected.parts;if(inspected.unverified)unverified++;
        const candidates=withAttachments?attachmentCandidates(row,budget):[],wanted=hits.filter(hit=>hit.row.messageOrdinal===ordinal);
        onMessage?.(parts.map(part=>part.text).join('\n'),ordinal);
        if(!wanted.length)return;
        if(wanted.some(hit=>hit.attachments))parts.push(...await extractedSources(row,await selectedAttachments(candidates)));
        const revision=digest(row),intrinsic=typeof row.id==='string'&&/^[A-Za-z0-9_.:-]{1,256}$/.test(row.id),messageId=intrinsic?row.id:'legacy-ordinal:'+ordinal;
        const windows=new Map(),needed=new Set(wanted.map(hit=>hit.row.source+'\0'+hit.canonicalStart));let chunkOrdinal=0;
        for(const part of parts){if(windows.size===needed.size)break;for(const window of slices(part.text,sliceGeneration)){const key=part.field+'\0'+window.canonicalStart;if(needed.has(key))windows.set(key,{window,chunkOrdinal});chunkOrdinal++;if(windows.size===needed.size)break;}}
        let messageText;
        for(const hit of wanted){
          const source=parts.find(part=>part.field===hit.row.source);
          if(!source||hit.end>source.text.length||hit.row.contentRevision!==(source.revision?digest([revision,source.revision]):revision))continue;
          const found=windows.get(source.field+'\0'+hit.canonicalStart),window=found?.window;
          if(!window||found.chunkOrdinal!==hit.row.chunkOrdinal||window.start!==hit.row.start||window.end!==hit.row.end||hit.row.messageId!==messageId||hit.row.messageIdBasis!==(intrinsic?'intrinsic':'physical-ordinal')||hit.row.turnSeq!==turn||hit.row.turnSeqBasis!==basis||digest({text:window.text,ranges:window.ranges})!==hit.windowHash||rangeAt(window.ranges,hit.at).from!==hit.start||rangeAt(window.ranges,hit.at+hit.width-1).to!==hit.end)throw fail('shard_source_mismatch');
          resolved.push({hit,sourceText:source.text,messageText:messageText??=normalize(parts.map(part=>part.text).join('\n')),revalidate:source.revalidate});
        }
      },{check});
      if(!proof||proof.epoch!==epoch||hits.length&&proof.revision!==hits[0].sourceRevision)return null;
      const sequence=host.sourceSequence(sid);if(typeof sequence!=='string'&&!(Number.isSafeInteger(sequence)&&sequence>=0))throw fail('source_invalid');
      return {sid,proof,sequence,unverified,resolved};
    }
    // One verified hit on its way out. Rights and sequence are compared before and after the projection; the consumer reads
    // every source once more before anything is sent (13as final).
    async function disclosedHit(item,extra,{context,access,sourceChecks}){
      const {hit,sid,proof,sequence,sourceText,revalidate}=item;
      const current=async()=>await authorizedNow(sid,context,access)&&await epochOf(sid,context,access)===proof.epoch&&host.sourceSequence(sid)===sequence&&(!revalidate||await revalidate());
      if(!await current())return null;
      const snippetStart=Math.max(0,hit.start-60),room=Math.min(sourceText.length,hit.end+120),snippetEnd=Math.min(room,snippetStart+600);
      const reference=Object.freeze({...hit.row,...extra,matchStart:hit.start,matchEnd:hit.end,snippetStart,snippetEnd,...(snippetEnd<room?{snippetTruncated:true}:{})});
      const projected=await host.project({sourceText,text:sourceText.slice(snippetStart,snippetEnd),reference,start:hit.start,end:hit.end,context,access,revalidate});
      if(keys(projected)!=='reference,snippet'||typeof projected.snippet!=='string'||Buffer.byteLength(JSON.stringify(projected))>16384)throw fail('projection_invalid');
      const disclosed=clone(projected);if(!await current())return null;
      if(revalidate)sourceChecks.push(revalidate);
      return disclosed;
    }
    // One pass over the index for one question, or for several that the same scope is going to ask (options.also): the later ones
    // find their part here, as long as neither the index nor the list of conversations has changed.
    const passes=new WeakMap();
    async function passFor(query,context,access,options,check){
      const kept=options.also?.length?passes.get(context):null;
      if(kept?.found.has(query)&&kept.access.revision===access.revision&&kept.skipTurn===options.skipTurn&&indexUnchanged(kept.mutation)&&kept.order?.length===options.order?.length&&kept.order?.every((sid,n)=>sid===options.order[n]))return kept;
      const questions=[...new Set([query,...options.also||[]])].map(text=>({text,asked:planOf(text),literal:[],some:[]})).filter(one=>one.asked);
      const mutation=mutationState(),manifests=new Map(),catalog=await host.catalog();
      if(!Array.isArray(catalog)||new Set(catalog).size!==catalog.length||catalog.some(sid=>!valid(sid)))throw fail('catalog_invalid');
      const known=new Set(catalog),ordered=Array.isArray(options.order)?options.order.filter(sid=>known.has(sid)):catalog,rank=new Map(ordered.map((sid,n)=>[sid,n]));
      const stopAt=Number.isFinite(options.scanUntil)?options.scanUntil:Infinity;
      const outOfTime=Object.freeze({scanTime:true}),unsearched=new Set();
      // The first one always comes first. After that what another search has begun last, and only then the next one in order.
      const left=new Set(ordered),next=()=>{let sid=left.values().next().value;if(sid!==ordered[0])for(const piece of inHand.values())if(left.has(piece.sid))sid=piece.sid;left.delete(sid);return sid;};
      const scanSession=async sid=>{check();
        // The first one gets some time more: every request has to come at least one conversation further.
        const until=sid===ordered[0]?stopAt+1500:stopAt;
        if(Date.now()>=until){unsearched.add(sid);return null;}
        if(!await authorizedNow(sid,context,access))return null;
        // The manifest stays in hand until the conversation has been gone through, so that another search can still join.
        return together(sid,'manifest',()=>currentManifest(sid),value=>readSession(sid,value,until));
      };
      const readSession=async(sid,value,until)=>{
        const epoch=await epochOf(sid,context,access);manifests.set(sid,value);
        if(!value||!compatible(value)||value.epoch!==epoch)return null;
        const matchers=questions.map(one=>matcher(one.asked,value)),finish=()=>{for(const one of matchers)one.finish();};
        try{
          const complete=await eachRow(sid,value,row=>{
            if(Date.now()>=until)throw outOfTime;
            if(row.turnSeq!==options.skipTurn)for(const one of matchers)one.visit(row);
          },check);
          if(!complete)return null;finish();
        }catch(error){if(error!==outOfTime)throw error;finish();unsearched.add(sid);}
        return {sid,best:matchers.map(one=>one.best)};
      };
      check();{const pooled=await orderedPool(ordered,()=>scanSession(next()),{onSettled:part=>{part?.best.forEach((best,n)=>{if(!best.length)return;const {literal,some}=questions[n];if(best[0].tier<2)literal.push({sid:part.sid,best:best.filter(hit=>hit.tier<2)});else some.push({sid:part.sid,best});});}});
        const failure=poolFailure(pooled.settled,options.timeout);if(failure)throw failure;}
      // Time was up: the answer covers everything before the first conversation that was not read to its end, so that the next
      // request can go on from there. If even the first one is too long for a request, it counts as read in part (cutShort).
      const cut=unsearched.size?Math.max(1,Math.min(...[...unsearched].map(sid=>rank.get(sid)))):ordered.length,before=part=>rank.get(part.sid)<cut;
      const byOrder=(a,b)=>a.best[0].tier-b.best[0].tier||(a.best[0].tier===2?b.best[0].words-a.best[0].words:0)||rank.get(a.sid)-rank.get(b.sid);
      const pass={access,order:options.order,skipTurn:options.skipTurn,mutation,manifests,ordered,rank,unsearched,cut,found:new Map(questions.map(one=>[one.text,{asked:one.asked,literal:one.literal.filter(before).sort(byOrder),some:one.some.filter(before).sort(byOrder)}]))};
      if(options.also?.length)passes.set(context,pass);return pass;
    }
    // The literal search. Only the text decides, no model takes part. One conversation gives one row, in the order of
    // 06h1's tiers and, within a tier, in the order that the caller gives (newest first). Rows of tier 2 hold only some of
    // the words: they are hints for the related group and carry match 'some'. pick: the caller puts them in order and leaves some out.
    async function search(query,context,limit=20,options={}){
      const sliceGeneration=SLICE_CACHE.generation,check=typeof options.check==='function'?options.check:()=>{};check();
      if(typeof query!=='string'||query.length<2||query.length>OVERLAP||!planOf(query))throw fail('query_invalid');
      const access=await scopeAccess(context),cap=Math.min(50,Math.max(1,Math.floor(Number(limit)||20))),hints=Math.min(10,Math.max(0,Math.floor(Number(options.hints)||0)));
      const {mutation,manifests,ordered,rank,unsearched,cut,found}=await passFor(query,context,access,options,check),{asked,literal,some}=found.get(query);
      options.scanned?.();const listed=hintsInOrder({some,literal},options.pick,()=>ordered.slice(0,cut));
      // Only what will be shown is read again and proved: the first rows, and one or two more in case one has just changed.
      const results=[],sequences=new Map(),reuse=new Map(),sourceChecks=[],dropped=new Set();
      const show=async(list,wanted,match)=>{
        let shown=0;const parts=new Map(list.map(part=>[part.sid,part]));
        const pooled=await orderedPool(list.map(part=>part.sid),async sid=>{check();
          if(!await authorizedNow(sid,context,access))return null;
          const read=await readHits(sid,parts.get(sid).best,{check,sliceGeneration});if(!read)return null;
          const {proof,sequence,unverified}=read,selected=manifests.get(sid);
          if(selected?.attachments===0){const proven={generation:selected.generation,epoch:proof.epoch,revision:proof.revision,sequence,unverified};reuse.set(sid,proven);if(selected.epoch===proof.epoch&&selected.sourceRevision===proof.revision)rememberCoverage(sid,proven);}
          for(const item of read.resolved.sort((a,b)=>a.hit.tier-b.hit.tier)){
            const tier=SearchWords.tier(asked,item.messageText);if(tier<0||match==='words'&&tier>1)continue;
            const disclosed=await disclosedHit({...item,sid,proof,sequence},item.hit.entity?{matchKind:'lexical-entity'}:{},{context,access,sourceChecks});
            if(disclosed)return {sid,sequence,row:{...disclosed,match:tier<2?'words':'some',tier,score:tier===0?30+item.hit.words:item.hit.words,rankScore:2-tier+1/(61+rank.get(sid))}};
          }
          dropped.add(sid);return null;
        },{width:()=>Math.max(1,wanted+2-shown),stop:()=>shown>=wanted||shown>0&&Date.now()>=(options.proveUntil??Infinity),onSettled:value=>{if(!value||shown>=wanted)return;shown++;sequences.set(value.sid,value.sequence);results.push(value.row);}});
        const failure=poolFailure(pooled.settled,options.timeout);if(failure)throw failure;
      };
      check();await show(literal,cap,'words');
      if(hints&&literal.length<10&&!(Date.now()>=options.proveUntil)&&(!options.previewHints||options.previewHints(cut,literal.map(part=>part.sid))))await show(listed,hints,'some');
      const covered=new Set(),coverageSequences=new Map(),observedManifests=new Map(),pendingIds=new Set(),rereading=new Set();
      const coverageState=await rawCoverage({context,access,seen:covered,sequences:coverageSequences},{...options,reuse,observed:observedManifests,manifests,mutation,pendingIds,rereading,unread:new Set(ordered.slice(cut))});check();
      for(const verify of sourceChecks)if(!await verify())throw fail('source_changed');
      if(host.assertScope(context,access)!==true||[...sequences].some(([sid,seq])=>host.sourceSequence(sid)!==seq||host.assertAuthorized(sid,context,access)!==true)||[...covered].some(sid=>host.assertAuthorized(sid,context,access)!==true||host.sourceSequence(sid)!==coverageSequences.get(sid)))throw fail('disclosure_changed');
      if(unsearched.size)Object.assign(coverageState,{complete:false,...(cut<ordered.length?{unsearchedSessions:ordered.length-cut}:{}),...(unsearched.has(ordered[0])?{cutShort:1}:{})});
      const result={query,results,coverage:coverageState,ranking:'words-v1',scope:{mode:'message-shards',sampling:false,coordinate:'utf16',maxQueryChars:OVERLAP}};
      searchProofs.set(result,{context,access,mutation,observedManifests,coverageSequences,selectedEpochs:new Map([...sequences.keys()].map(sid=>[sid,manifests.get(sid)?.epoch])),pendingIds,rereading,
        cutThread:unsearched.has(ordered[0])?ordered[0]:null,literal:literal.map(part=>part.sid).filter(sid=>!dropped.has(sid)),stoppedAt:ordered[cut]??null});return result;
    }
    // The second group: conversations with a passage near the question. All are ranked inside the program by stored numbers, and
    // nothing of that leaves. Then, in this order, a candidate has to pass: rights and project, what the caller leaves out, no
    // literal hit (that belongs to the first group), and the same text as when its numbers were made. Whatever does not pass is
    // passed over and the next one takes its place, so a conversation that is being written spoils nothing.
    const PASSED_OVER=/^session_(?:search|fulltext|fulltext_source)\.(?:source_changed|busy|deleted|source_denied|shard_invalid|shard_source_mismatch|source_invalid|session_owner_required|identifier_sensitive|identifier_projection)$/;
    async function related(query,context,options={}){
      const check=typeof options.check==='function'?options.check:()=>{},st=backgroundState,sliceGeneration=SLICE_CACHE.generation;check();
      if(typeof query!=='string'||query.length<2||query.length>OVERLAP)throw fail('query_invalid');
      const limit=Math.min(10,Math.max(1,Math.floor(Number(options.limit)||5))),rankUntil=Number.isFinite(options.rankUntil)?options.rankUntil:Date.now()+2000;
      const access=await scopeAccess(context),asked=SearchWords.plan(query,typeof SemanticRetrieval!=='undefined'?SemanticRetrieval.structuredIds:undefined),answer=(state,extra={})=>({query,state,results:[],...extra});
      if(asked.codes.length)return answer('code');
      const policy=typeof host.backgroundPolicy==='function'?await host.backgroundPolicy():{semantic:true};
      if(policy.semantic!==true)return answer('off');
      if(isPaused()||!vectorStoreEnabled||!host.encoder)return answer(isPaused()?'paused':'unavailable');
      const guard=async()=>{check();if(host.assertScope(context,access)!==true)throw fail('disclosure_changed');};
      let question=questions.get(query);
      if(!question||question.lifecycle!==host.modelLifecycle?.()){
        try{question=await SessionPassages.ask(host.encoder,query,{scopeId:access.scopeId,signal:options.signal,deadline:rankUntil,guard:semanticFailures.guard(guard)});}
        catch(error){if(!semanticFailures.degradable(error,options.signal))throw error;question={state:'unavailable'};}
        await guard();if(question.state!=='ready'){if(question.state==='loading')host.semanticWarm?.();return answer(question.state);}
        question.lifecycle=host.modelLifecycle?.();questions.set(query,question);while(questions.size>32)questions.delete(questions.keys().next().value);
      }
      const space=spaceOf(question.model),floor=Number.isFinite(options.minimum)?options.minimum:SessionPassages.FLOOR,/* of the hints that the caller has: the ones that are not near */far=[];
      let looked=0,read=0;const catalog=(await recentFirst(await host.catalog())).filter(sid=>valid(sid)&&!st.excluded.has(sid)),ranked=[],count={sessions:catalog.length,prepared:0,unsearched:0,passages:0};
      let breathe=Date.now()+12;
      const loaded=await orderedPool(catalog,async sid=>{check();
        if(Date.now()>=rankUntil)return {sid};
        const entry=await passages.load(sid,space);if(Date.now()>=breathe){await new Promise(resolve=>typeof setImmediate==='function'?setImmediate(resolve):resolve());breathe=Date.now()+12;}return {sid,entry};
      },{width:4,onSettled:({sid,entry})=>{
        if(entry===undefined){count.unsearched++;return;}
        const seen=st.encoded.get(sid),whole=seen?seen.sequence===host.sourceSequence(sid)&&!seen.tries:entry?.complete===true;if(whole)count.prepared++;if(entry===null)return;
        count.passages+=entry.count;const near=SessionPassages.nearest(entry,question.vectors,question.mark);if(whole&&near?.value<SessionPassages.HINT&&options.hints?.has(sid))far.push(sid);if(!near||near.value<floor)return;
        ranked.push({sid,value:near.value,best:[...near.best.filter(one=>one.value>=floor),...(near.name?[near.name]:[])].map(({n,value})=>({key:SessionPassages.hexAt(entry.keys,n),sha:SessionPassages.hexAt(entry.texts,n),place:entry.places[n],value}))});
      }});
      {const failure=poolFailure(loaded.settled,options.timeout);if(failure)throw failure;}
      passages.used();ranked.sort((a,b)=>b.value-a.value);
      const results=[],sourceChecks=[],literalTier=text=>{if(options.literalToo===true)return false;const tier=SearchWords.tier(asked,SearchWords.fold(text));return tier===0||tier===1;};
      const approved=new Set(),above=new Set();
      const consider=async(candidate,attempt=0)=>{const {sid,best,value:nearness}=candidate;try{check();
        if(!await authorizedNow(sid,context,access)||options.accepts&&await options.accepts(sid)!==true)throw fail('source_denied');
        const value=await currentManifest(sid),heads=host.headTextsInScope?.(sid,context,access)||[];check();
        if(!value||value===malformedManifest||!compatible(value)||value.epoch!==await epochOf(sid,context,access))throw fail('source_denied');
        if(literalTier(heads.map(([,text])=>text).join('\n'))){above.add(sid);throw fail('source_denied');}
        read++;const wanted=new Map(best.map(passage=>[passage.key,passage])),places=new Set(best.map(passage=>passage.place)),hits=[],named=[];
        for(const window of headWindows(sid,heads))if(wanted.has(window.key))named.push({field:window.field,value:wanted.get(window.key).value});
        if(!await eachRow(sid,value,row=>{if(places.has(row.messageOrdinal)&&row.turnSeq!==options.skipTurn)for(const window of windowsOf(sid,row)){const passage=wanted.get(window.key);if(passage)hits.push({...hitAt(row,value,window.at,window.next-window.at),near:passage.value,sha:passage.sha,attachments:attachmentField.test(row.source)});}},check))throw fail('source_changed');
        // The whole conversation is read once: it may hold the words somewhere else, and then it is a literal hit.
        let literal=false;const now=await readHits(sid,hits,{check,sliceGeneration,epoch:value.epoch,onMessage:text=>{literal=literal||literalTier(text);}});
        if(literal)above.add(sid);if(!now||literal)throw fail('source_denied');
        const name=named.sort((a,b)=>b.value-a.value)[0];
        for(const item of now.resolved.sort((a,b)=>b.hit.near-a.hit.near)){
          if(hash(item.sourceText.slice(item.hit.start,item.hit.end))!==item.hit.sha)continue;
          const disclosed=await disclosedHit({...item,sid,proof:now.proof,sequence:now.sequence},{matchKind:'semantic'},{context,access,sourceChecks});
          if(disclosed){approved.add(sid);return {sid,...disclosed,near:nearness};}
        }
        if(name){approved.add(sid);return {sid,reference:null,field:name.field,near:nearness};}
        throw fail('source_denied');
      }catch(error){
        // The scope compares all its sources at once, so the error may belong to another candidate. That one leaves, and this one is looked at again.
        // A change of one that already stands in the answer stops everything; a mere refusal only takes the candidate out.
        if(!PASSED_OVER.test(String(error?.code)))throw error;const other=error.sid||sid,changed=!!error.sid||/\.(?:source_changed|busy|deleted)$/.test(error.code);
        if(approved.has(other)||host.passOver?.(other,context)===false&&changed||other!==sid&&attempt>=20)throw error;
        return other===sid?null:consider(candidate,attempt+1);
      }};
      const most=limit*4+20,shown=await orderedPool(ranked,one=>{looked++;return consider(one);},{width:()=>Math.max(1,Math.min(4,limit+1-results.length)),stop:()=>results.length>=limit||read>=most||Date.now()>=(options.showUntil??Infinity),onSettled:row=>{if(!row)return;if(results.length<limit)results.push(row);else host.passOver?.(row.sid,context);}});
      {const failure=poolFailure(shown.settled,options.timeout);if(failure)throw failure;}
      // Empty is an answer only if everything was compared. Otherwise there was no time, and the page asks once more.
      count.above=above.size;if(!results.length&&(count.unsearched||looked<ranked.length&&read<most))return answer('timeout',{count});
      check();for(const verify of sourceChecks)if(!await verify())throw fail('source_changed');
      if(host.assertScope(context,access)!==true)throw fail('disclosure_changed');
      return answer('ready',{results,count,...(far.length?{far}:{})});
    }
    async function revalidate(result,context,options={}){
      const proof=searchProofs.get(result);if(!proof||proof.context!==context)throw fail('disclosure_changed');
      const check=typeof options.check==='function'?options.check:()=>{},rows=[...proof.observedManifests];let changed=0;
      check();{const revalidated=await orderedPool(rows,async([sid,generation])=>{
        check();if(host.assertAuthorized(sid,context,proof.access)!==true||host.sourceSequence(sid)!==proof.coverageSequences.get(sid))throw fail('disclosure_changed');
        if(proof.selectedEpochs.has(sid)&&await host.epoch(sid)!==proof.selectedEpochs.get(sid))throw fail('source_changed');
        if(indexUnchanged(proof.mutation))return false;const current=await currentManifest(sid);check();return (current?.generation||null)!==generation;
      },{onSettled:value=>{if(value===true)changed++;}});const failure=poolFailure(revalidated.settled,options.timeout);if(failure)throw failure;}
      check();if(host.assertScope(context,proof.access)!==true)throw fail('disclosure_changed');return {changed};
    }
    // 151 阶段 4A(150 S6/S7/S14/S15):后台增量建索引与编码。线程搜索不再在请求里建索引,只 kick() 一下;调度器空闲时
    // (没有在飞的回合 —— 有请求在 drain() 等它时除外)按 200 ms 片推进、片间让出,单个会话建索引内部照旧每 16 ms 让出
    // 事件循环;有搜索在读(读租约)时照常建 shard,只把「提交」押到租约放掉之后(exclusive)。编码则让给在读的搜索。每片走维护准入(维护期不起新片;在飞的被 maintenancePause 截住)与 run 链(与 invalidate、
    // pause 串行)。撤权即停:每片开头重读配置(索引关/暂停 → 停);编码每批前再核语义开关、暂停与该会话的进程内
    // sequence,运行时在发出前还会回调 beforeEncode 再核一次;落盘前核 epoch 与 manifest generation。
    // 150 S7:单个会话超出预算或失败 → 记跳过标记(原因、次数、下次重试时刻)换下一个,不挡后面的会话;到期后预算加倍重试。
    // 已核过的会话按进程内 sequence 记账,sequence 没变就不重读;搜索看到 pending 时把那几条点名重查(外部改盘也认得出)。
    // 没有宿主计时器(单文件 vm 夹具)时不自动调度,由调用方 backgroundTick() 推进。
    const backgroundState={enabled:typeof host.backgroundPolicy==='function',started:false,timer:null,active:null,again:false,urgent:0,waiters:[],
      lexical:{cursor:0,full:true,done:false,serial:undefined,passSerial:undefined,built:0,failed:0},encode:{cursor:0,done:false,serial:undefined,passSerial:undefined,model:null,stall:null,order:null},
      checked:new Map(),encoded:new Map(),skipped:new Map(),yields:new Map(),lastBusySliceAt:0,priority:new Set(),encodePriority:new Set(),/* 正在准备的那条会话:清点好的段落,和还没写盘的数 */fresh:new Map(),/* 管家自己的线程:不准备,也不算进总数 */excluded:new Set(),settled:false,totalBuilt:0,totalEncoded:0,state:'idle'};
    // 撤权(索引关/暂停)在后台片里一律当「暂停」处理:不记跳过标记,配置恢复后接着来。
    const backgroundRevoked=async()=>{checkPaused();const policy=await host.backgroundPolicy();if(!policy||policy.index!==true)throw fail('paused');return policy;};
    const bgTimers={set:host.timers?.setTimeout||(typeof setTimeout==='function'?setTimeout:null),clear:host.timers?.clearTimeout||(typeof clearTimeout==='function'?clearTimeout:null)};
    const budgetExceeded=Object.freeze({backgroundBudget:true});
    const bgSerial=()=>typeof host.sourceSerial==='function'?host.sourceSerial():null;
    const dueSkips=()=>{const now=Date.now();for(const row of backgroundState.skipped.values())if(row.until<=now)return true;return false;};
    function backgroundComplete(){const st=backgroundState;return st.started&&st.lexical.done&&!st.priority.size&&!st.skipped.size&&st.lexical.serial!==undefined&&st.lexical.serial===bgSerial();}
    // 还有活没干完、只是在等(首屏静默期、回合在跑、片间间隔)时报 waiting,前端据此接着拉,不当作「停了」。
    function backgroundStatus(){const st=backgroundState,waiting=st.state==='idle'&&(st.timer!==null||!!st.active)&&!backgroundComplete();return {state:isPaused()?'paused':waiting?'waiting':st.state,complete:backgroundComplete(),skippedSessions:st.skipped.size,...(st.skipped.size?{skipped:[...new Set([...st.skipped.values()].map(row=>row.code))].slice(0,4)}:{}),encodedFragments:st.totalEncoded};}
    function notifyBackground(){const list=backgroundState.waiters;backgroundState.waiters=[];for(const resolve of list)resolve();}
    // 已排着一个更晚的(比如运行时不可用时 30 s 后重试)就提前到这一次;已排着的更早就不动。
    function scheduleBackground(delay){const st=backgroundState;if(!st.enabled||!bgTimers.set||st.active)return;const at=Date.now()+Math.max(0,delay);
      if(st.timer!==null){if(st.timerAt<=at)return;if(bgTimers.clear)bgTimers.clear(st.timer);st.timer=null;}
      const timer=BACKGROUND_ROOT.runInAsyncScope(()=>bgTimers.set(()=>{if(st.timer!==timer)return;st.timer=null;void backgroundTick().catch(()=>{});},Math.max(0,delay)));st.timer=timer;st.timerAt=at;if(typeof timer?.unref==='function')timer.unref();}
    function wakeBackground(){const st=backgroundState;if(st.started&&st.again&&!st.active){st.again=false;scheduleBackground(0);}}
    function backgroundKick(options={}){
      const st=backgroundState;if(!st.enabled)return false;st.started=true;
      // 4A 复审 F4:点名的会话若有跳过标记且正文没变(sequence 相同),标记、退避与加倍预算原样保留,不因每一发搜索重置。
      const proof=options.result?searchProofs.get(options.result):null;if(proof?.pendingIds)for(const sid of proof.pendingIds){const skip=st.skipped.get(sid);if(skip&&skip.sequence===host.sourceSequence(sid))continue;st.checked.delete(sid);st.encoded.delete(sid);st.skipped.delete(sid);st.priority.add(sid);st.encodePriority.add(sid);}
      st.settled=false;
      if(options.force===true)st.lexical.full=true;
      if(st.active){st.again=true;return true;}scheduleBackground(0);return true;
    }
    // 请求在等后台把它点名的几条会话建完(与它们的向量编完):只等不建,到 until 为止。等待期间这些会话建索引失败
    // (命名空间被改、策略冲突、钥匙不可用、维护准入关闭……)照修前的口径从这一发上抛 —— 失败面不因改成后台而被吞掉;
    // 只有「超出预算」是跳过标记、不上抛(150 S7)。
    async function backgroundDrain({result=null,until=Date.now()+1500,check=()=>{}}={}){
      const st=backgroundState;if(!st.enabled)return {progressed:false};const before=st.totalBuilt,started=Date.now(),wanted=searchProofs.get(result)?.pendingIds||new Set();let failure=null;st.urgent++;
      // 点名的会话建完就不再等;它们的向量最多再等 1.5 s(编码慢时语义下一发补,不拖住词法结果)。
      let lexicalAt=0;// 点名的几条都已提交(或已记跳过)就够了。整库那一遍在别的聊天不停写入时永远走不完,修前每一发都陪它等到截止。
      const named=()=>wanted.size>0&&[...wanted].every(sid=>!st.priority.has(sid)&&(st.checked.has(sid)||st.skipped.has(sid)));
      const lexicalSatisfied=()=>named()||st.lexical.done&&!st.priority.size&&!(st.active&&st.state==='building');
      const satisfied=()=>{if(!lexicalSatisfied()){lexicalAt=0;return false;}if(!lexicalAt)lexicalAt=Date.now();return !st.encodePriority.size&&!st.active&&st.timer===null&&!st.again||Date.now()-lexicalAt>=1500;};
      try{backgroundKick({result});for(;;){check();if(failure||Date.now()>=until||satisfied()||st.settled&&!st.active)break;
        // 没有宿主计时器(单文件 vm 夹具):在这里逐片推进,同样只推到 until 为止。
        if(!bgTimers.set){const outcome=await backgroundTick();if(outcome&&'error'in outcome){failure={error:outcome.error};break;}if(!outcome?.again)break;continue;}
        const watched=st.active;await new Promise(resolve=>{st.waiters.push(resolve);const timer=bgTimers.set(resolve,Math.max(1,Math.min(50,until-Date.now())));if(typeof timer?.unref==='function')timer.unref();});
        if(watched&&st.lastError&&st.lastError.at>=started)failure={error:st.lastError.error};}}
      finally{st.urgent--;}
      if(failure)throw failure.error;
      for(const sid of wanted){const skip=st.skipped.get(sid);if(skip&&skip.failed&&skip.at>=started)throw skip.error;}
      check();return {progressed:st.totalBuilt>before};
    }
    async function backgroundTick(){
      const st=backgroundState;if(!st.enabled)return {again:false};if(st.active)return st.active;st.started=true;
      const work=(async()=>{
        if(isPaused()){st.state='paused';return {again:false};}
        let policy;try{policy=await host.backgroundPolicy();}catch{return {again:true,delay:BACKGROUND_BUSY_RETRY_MS};}
        const purgeDisabled=policy?.semantic===false&&vectorStoreEnabled&&!st.vectorsPurged;
        if(!policy||policy.index!==true&&!purgeDisabled){st.state='disabled';st.priority.clear();st.encodePriority.clear();clearPassages();return {again:false};}
        if(policy.semantic!==true||!vectorStoreEnabled||!host.encoder)st.encodePriority.clear();
        if(!st.urgent){if(priorityReaders>0)return {again:true,delay:200};const quiet=lastPriorityRelease+BACKGROUND_QUIET_MS-Date.now();if(quiet>0)return {again:true,delay:quiet};}
        if(policy.semantic===true)st.vectorsPurged=false;
        // 4A 二审 (c):有回合或代理在跑时不再整段停摆 —— 每 3 s 放行一片(低占空比),点名的会话也就有进度。
        if(!st.urgent&&hostBusy()){const wait=st.lastBusySliceAt+BACKGROUND_BUSY_SLICE_EVERY_MS-Date.now();if(wait>0)return {again:true,delay:Math.min(wait,BACKGROUND_BUSY_SLICE_EVERY_MS)};st.lastBusySliceAt=Date.now();}
        const admit=typeof host.admit==='function'?host.admit:work=>work();
        const serial=bgSerial(),lexical=st.lexical;
        // 4A 复审 F2:语义关了就把盘上已有的向量文件全部删掉(一次;再打开后由后台重编)。
        if(policy.semantic!==true&&vectorStoreEnabled&&!st.vectorsPurged)return await admit(()=>run(()=>purgeVectorsUnit()));
        if(st.priority.size||lexical.cursor>0||!lexical.done||lexical.full||serial!==null&&serial!==lexical.serial||dueSkips())return await admit(()=>run(()=>lexicalUnit(serial)));
        if(policy.semantic===true&&vectorStoreEnabled&&host.encoder&&(st.encodePriority.size||!st.encode.done||st.encode.cursor>0||st.encode.serial!==serial))return await admit(()=>run(()=>encodeUnit(serial)));
        st.state='idle';return {again:false};
      })();
      st.active=work;let outcome;
      try{outcome=await work;}catch(error){const paused=error?.code==='session_fulltext.paused';st.state=paused?'paused':'retry';outcome=paused?{again:false}:{again:true,delay:BACKGROUND_BUSY_RETRY_MS*4,error};if(!paused)st.lastError={error,at:Date.now()};}
      finally{st.active=null;}
      if(!outcome.again&&!outcome.idleWait&&!st.again||outcome.retryLater)st.settled=true;
      notifyBackground();
      // 片在「有读租约」时让出:租约放掉时 wakeBackground 会再排;片收尾前租约已经放掉的(唤醒时片还在跑、被吞掉)这里补排。
      if(outcome.idleWait){if(readers===0){st.again=false;scheduleBackground(0);}}
      else if(outcome.again||st.again){st.again=false;scheduleBackground(outcome.delay??BACKGROUND_GAP_MS);}
      return outcome;
    }
    const backgroundYield=Object.freeze({backgroundYield:true});
    const bgCatalog=()=>typeof host.backgroundCatalog==='function'?host.backgroundCatalog():host.catalog();
    // 删除排着队、或(没有请求在等时)宿主不空闲:后台在下一个检查点让出 run 链。
    // 4A 二审 (c):删除排队时一律让;宿主不空闲(有回合在跑)时,同一条会话至多让 2 次,之后建完为止(否则持续有回合时大会话
    // 永远建不完);只有代理在跑(host.busy)不让 —— 那只降低起片频率。
    function hostBusy(){return typeof host.idle==='function'&&host.idle()!==true||typeof host.busy==='function'&&host.busy()===true;}
    function yieldRequested(sid=null){if(invalidatesQueued>0)return true;if(backgroundState.urgent||typeof host.idle!=='function'||host.idle()===true)return false;return sid===null||(backgroundState.yields.get(sid)||0)<BACKGROUND_MAX_YIELDS;}
    async function purgeVectorsUnit(){
      const st=backgroundState;checkPaused();const catalog=await bgCatalog();if(!Array.isArray(catalog)||catalog.some(sid=>!valid(sid)))throw fail('catalog_invalid');
      try{for(const sid of catalog){checkPaused();if(yieldRequested())return {again:true,delay:BACKGROUND_BUSY_RETRY_MS};if(!await vectorFileExists(sid))continue;
          const done=await exclusive(()=>removeOwned(sid,[VECTOR_FILE],checkPaused),yieldRequested);if(done===EXCLUSIVE_YIELDED)return {again:true,delay:BACKGROUND_BUSY_RETRY_MS};
          // 二审建议 P6:删一条就忘一条(内存、编码记账),中途让出后语义又打开时这条会被重编。
          passages.evict(sid);st.fresh.delete(sid);st.encoded.delete(sid);st.encode.done=false;}
      }catch(error){if(error?.code==='session_fulltext.paused'){st.state='paused';return {again:false};}throw error;}
      clearPassages();st.encoded.clear();st.encode.done=false;st.vectorsPurged=true;return {again:true,delay:BACKGROUND_GAP_MS};
    }
    async function lexicalUnit(serial){
      const st=backgroundState,lexical=st.lexical,pending=[];checkPaused();building=true;st.state='building';const sliceEnd=Date.now()+BACKGROUND_SLICE_MS;
      try{
        await beginBuilding();const catalog=await bgCatalog();if(!Array.isArray(catalog)||catalog.some(sid=>!valid(sid))||new Set(catalog).size!==catalog.length)throw fail('catalog_invalid');
        const present=new Set(catalog);for(const map of [st.checked,st.encoded,st.skipped])for(const sid of [...map.keys()])if(!present.has(sid))map.delete(sid);
        if(lexical.cursor===0&&!st.priority.size){lexical.passSerial=serial;lexical.passFull=lexical.full;lexical.full=false;if(lexical.built||lexical.failed)st.encode.done=false;lexical.built=0;lexical.failed=0;await exclusive(()=>purgeMissing(catalog,checkPaused));}
        const failed=(sid,sequence,skip,budget,error)=>{lexical.failed++;st.checked.delete(sid);
          const attempts=(skip&&skip.sequence===sequence?skip.attempts:0)+1,over=error===budgetExceeded;st.skipped.set(sid,{code:over?'budget':String(error?.code||'error').slice(0,80),failed:!over,error:over?null:error,at:Date.now(),sequence,budget,attempts,until:Date.now()+BACKGROUND_SKIP_RETRY_MS*Math.min(16,2**(attempts-1))});};
        const visit=async sid=>{
          const sequence=host.sourceSequence(sid),skip=st.skipped.get(sid);
          if(skip){if(skip.sequence!==sequence)st.skipped.delete(sid);else if(skip.until>Date.now())return;}
          const budget=skip&&skip.sequence===sequence?Math.min(BACKGROUND_MAX_BUDGET_MS,skip.budget*2):BACKGROUND_SESSION_BUDGET_MS,deadline=Date.now()+budget;
          // 4A 复审 F3:建一条会话途中有删除排队、或回合开始了(且没有请求在等),在下一个检查点让出 run 链:不记跳过标记,
          // 已写的 shard 照常清掉,下一片重建。
          const check=()=>{checkPaused();if(yieldRequested(sid))throw backgroundYield;if(Date.now()>=deadline)throw budgetExceeded;};
          try{const outcome=await build(sid,check,{background:true,deferCommit:job=>{pending.push({...job,sid,sequence,skip,budget});}});st.yields.delete(sid);if(outcome!=='deferred'){st.skipped.delete(sid);st.checked.set(sid,sequence);}}
          // 二审建议 P5:让出的会话放回点名队列最前,complete 在它建完之前一直为假。
          catch(error){if(error?.code==='session_fulltext.paused')throw error;if(error===backgroundYield){st.checked.delete(sid);st.yields.set(sid,(st.yields.get(sid)||0)+1);st.priority=new Set([sid,...st.priority]);throw error;}failed(sid,sequence,skip,budget,error);}
        };
        // 攒下的提交:没有读租约(或攒满 32 条、片要收尾)时在一次 exclusive 里依次提交;单条失败照常记跳过标记,暂停则其余全部放弃。
        // 每次 exclusive 至多提交 16 条,读者一来就让(非阻塞模式);阻塞模式(攒满 128 条或片收尾)提交到清空为止。
        const flush=async(blocking=true)=>{while(pending.length){if(!blocking&&(readers>0||readersWaiting>0))return;const jobs=pending.splice(0,16);const outcome=await exclusive(async()=>{for(let n=0;n<jobs.length;n++){const job=jobs[n];
          try{await job.commit();lexical.built++;st.totalBuilt++;st.skipped.delete(job.sid);st.checked.set(job.sid,job.sequence);}
          catch(error){await job.abort().catch(()=>{});if(error?.code==='session_fulltext.paused'){for(const rest of jobs.slice(n+1))await rest.abort().catch(()=>{});throw error;}failed(job.sid,job.sequence,job.skip,job.budget,error);}}},()=>invalidatesQueued>0);
          /* 提交只为排队的删除让路(回合在跑不让,否则建好的批永远提交不了);让出的会话放回点名队列 */if(outcome===EXCLUSIVE_YIELDED){for(const job of jobs){st.checked.delete(job.sid);st.priority.add(job.sid);await job.abort().catch(()=>{});}throw backgroundYield;}}};
        const step=async sid=>{while(priorityReaders>0&&!st.urgent)await new Promise(resolve=>priorityWaiters.push(resolve));checkPaused();await visit(sid);if(readers===0&&readersWaiting===0)await flush(false);else if(pending.length>=128)await flush(true);};
        for(const sid of [...st.priority]){checkPaused();st.priority.delete(sid);if(present.has(sid))await step(sid);if(Date.now()>=sliceEnd){await flush();return {again:true,delay:BACKGROUND_GAP_MS};}}
        while(lexical.cursor<catalog.length){
          checkPaused();
          // Bound speculative I/O. Only independent sessions overlap; publication
          // remains exclusive. Drain every lane before handling pause or yield.
          // Tiny libraries and retries stay serial to isolate slow-source budgets.
          const width=catalog.length<=4||st.skipped.size||readers||readersWaiting||st.urgent||hostBusy()||st.priority.size?1:4;
          const group=[];
          while(group.length<width&&lexical.cursor<catalog.length){
            if(lexical.cursor%128===127&&Date.now()>=sliceEnd)break;
            const sid=catalog[lexical.cursor++];
            if(lexical.passFull||st.checked.get(sid)!==host.sourceSequence(sid)||st.skipped.has(sid))group.push(sid);
          }
          if(group.length===1)await step(group[0]);
          else if(group.length){
            const jobs=await Promise.allSettled(group.map(visit));
            const failedJob=jobs.find(row=>row.status==='rejected');
            if(failedJob){
              for(const sid of group)st.priority.add(sid);
              throw failedJob.reason;
            }
            // A blocking source can consume the wall clock budget of all lanes.
            // Recheck those sessions individually instead of penalizing its peers.
            const timedOut=group.filter(sid=>st.skipped.get(sid)?.code==='budget');
            if(timedOut.length>1)for(const sid of timedOut){
              st.skipped.delete(sid);st.priority.add(sid);
            }
            await flush(pending.length>=128);
          }
          if(Date.now()>=sliceEnd)break;
        }
        await flush();
        if(lexical.cursor>=catalog.length){lexical.cursor=0;lexical.done=!st.priority.size;lexical.serial=lexical.passSerial;if(lexical.built||lexical.failed)st.encode.done=false;return {again:true,delay:BACKGROUND_GAP_MS};}
        return {again:true,delay:BACKGROUND_GAP_MS};
      }catch(error){if(error===backgroundYield)return {again:true,delay:BACKGROUND_BUSY_RETRY_MS};if(error?.code==='session_fulltext.paused'){st.state='paused';return {again:false};}throw error;}
      finally{for(const job of pending.splice(0)){st.checked.delete(job.sid);await job.abort().catch(()=>{});}building=false;if(st.state==='building')st.state='idle';await state(paused?'paused':'idle');}
    }
    // 一条会话还缺哪些段落:名字与摘要、正文、附件里读出的文字,新的在前。原文只按 shard 行的 contentRevision 从正文现读
    // (整行摘要相同 = 建索引时的同一段正文)。清点一次用到底:长会话要编几百片,片片重数会比编码还慢。
    async function preparationOf(sid,space,sequence){
      const st=backgroundState;if(typeof host.backgroundEligible==='function'&&await host.backgroundEligible(sid)!==true){st.excluded.add(sid);return 'skip';}st.excluded.delete(sid);
      const value=await currentManifest(sid);if(!value||value===malformedManifest||!compatible(value))return 'skip';
      const epoch=await host.epoch(sid);if(!HEX.test(epoch||'')||epoch!==value.epoch)return 'skip';
      const entry=await passages.load(sid,space,false),basis=digest([value.generation,value.shards]);if(entry?.complete&&entry.scripts&&entry.basis===basis)return 'done';/* Without scripts only the marks are missing: below everything is there already, and nothing is asked of the model. */
      const windows=[];
      if(!await eachRow(sid,value,row=>{for(const window of windowsOf(sid,row))windows.push({key:window.key,start:window.start,end:window.end,place:row.messageOrdinal,source:row.source,revision:row.contentRevision,mark:SessionPassages.markOf(row.text.slice(window.at,window.next))});},checkPaused))return 'skip';
      const heads=typeof host.headTexts==='function'?await host.headTexts(sid):[];
      const list=[...headWindows(sid,heads)].map(window=>({key:window.key,text:window.text,place:SessionPassages.NO_PLACE,mark:SessionPassages.markOf(window.text,true)})).concat(windows.reverse()).slice(0,SessionPassages.PASSAGES_PER_SESSION);
      const have=new Map((entry?SessionPassages.rowsOf(entry):SessionPassages.rowsOfOldFile(await passageFile(sid),sid,space)).map(row=>[row.key,row]));
      const originals=new Map(),byPlace=new Map(),missing=list.filter(window=>!have.has(window.key));
      for(const window of missing){if(window.text!==undefined){originals.set(window.key,window.text);continue;}const group=byPlace.get(window.place);if(group)group.push(window);else byPlace.set(window.place,[window]);}
      if(byPlace.size){
        const withAttachments=!!attachmentSource&&missing.some(window=>attachmentField.test(window.source)),budget=attachmentBudget();
        const proof=await host.scan(sid,async(row,ordinal)=>{checkPaused();if(host.noise(row))return;
          const candidates=withAttachments?attachmentCandidates(row,budget):[],wanted=byPlace.get(ordinal);if(!wanted)return;const revision=digest(row),parts=sources(row);
          if(wanted.some(window=>attachmentField.test(window.source)))parts.push(...await extractedSources(row,await selectedAttachments(candidates)));
          for(const part of parts){const current=part.revision?digest([revision,part.revision]):revision;for(const window of wanted)if(window.source===part.field&&window.revision===current&&window.end<=part.text.length)originals.set(window.key,part.text.slice(window.start,window.end));}
        },{check:checkPaused});
        if(!proof||proof.epoch!==epoch||host.sourceSequence(sid)!==sequence)return 'skip';
      }
      // A repeated passage still owns its own place and evidence. Only the inference is shared within this conversation.
      const groups=new Map();for(const window of missing){const text=originals.get(window.key);if(typeof text!=='string'||!text.length||text.length>8192)continue;const group=groups.get(text);if(group)group.push(window.key);else groups.set(text,[window.key]);}
      return {space,sequence,epoch,generation:value.generation,basis,list:list.map(({key,place,mark})=>({key,place,mark})),have,groups,unsaved:0,since:Date.now()};
    }
    // 返回 done / partial(片用完或有读租约,下一片接着编)/ skip / stop。
    async function encodeSession(sid,model,sliceEnd,sequence){
      const st=backgroundState,space=spaceOf(model);let work=st.fresh.get(sid);
      if(!work||work.space!==space||work.sequence!==sequence){st.fresh.delete(sid);work=await preparationOf(sid,space,sequence);if(typeof work==='string')return work;}
      const {epoch,list,have,groups}=work,revoked=async()=>{const policy=await backgroundRevoked();if(policy.semantic!==true)throw encodeRevoked;if(host.sourceSequence(sid)!==sequence)throw fail('source_changed');};
      const todo=[...groups.keys()];let outcome='done',encoded=0;
      for(let offset=0;offset<todo.length;){
        if(encoded&&(Date.now()>=sliceEnd||readers>0&&!st.urgent)||yieldRequested()||priorityReaders>0&&!st.urgent){outcome='partial';break;}
        await revoked();
        let count=Math.min(BACKGROUND_ENCODE_BATCH,todo.length-offset);const estimate=n=>typeof host.encoder.estimateEncodingBudget==='function'?host.encoder.estimateEncodingBudget('document',n):n*40;/* 4A 二审 (e):后台一批至多约 150 ms(运行时同一时刻只编一批,前台的查询/记忆重排不被长批挡成 overloaded) */while(count>1&&estimate(count)>BACKGROUND_ENCODE_BATCH_MS)count--;
        const texts=todo.slice(offset,offset+count);
        // A single slow document cannot be split further. Leave room for the pre-write source check.
        const minimumBudgetMs=Math.max(1,estimate(count));
        const budgetMs=Math.min(8000,Math.max(1000,minimumBudgetMs+Math.max(250,Math.ceil(minimumBudgetMs/4))));
        const result=await host.encoder.encode(texts,{role:'document',scopeId:BACKGROUND_SCOPE,priority:'background',maxWaitMs:0,budgetMs,deadline:Date.now()+budgetMs,minimumBudgetMs,beforeEncode:async()=>{checkPaused();if(host.sourceSequence(sid)!==sequence)throw fail('source_changed');}});
        if(!result?.ok){st.encode.stall=String(result?.reason||'unavailable');outcome=encoded?'partial':'stop';break;}
        if(result.modelFingerprint!==model||!Array.isArray(result.vectors)||result.vectors.length!==texts.length){st.encode.stall='model_changed';return 'stop';}
        texts.forEach((text,n)=>{const vector=result.vectors[n],keysOfText=groups.get(text);groups.delete(text);if(result.truncated?.[n]||!Array.isArray(vector)||!vector.length||vector.length>8192||!vector.every(Number.isFinite))return;const codes=SessionPassages.compress(vector);if(!codes)return;const sha=hash(text);for(const key of keysOfText){have.set(key,{key,sha,codes});work.unsaved++;st.totalEncoded++;}});
        offset+=count;encoded+=count;
        // 4A 二审 (e):批与批之间空出 50 ms,前台(查询编码、记忆重排)每 25 ms 一次的重试能插进来。
        if(offset<todo.length)await pauseBriefly(BACKGROUND_ENCODE_GAP_MS);
      }
      if(outcome!=='done'){st.fresh.delete(sid);st.fresh.set(sid,work);/* 点名的会话可能插到一条长会话中间:两条都留着 */while(st.fresh.size>2)st.fresh.delete(st.fresh.keys().next().value);if(!work.unsaved||work.unsaved<VECTOR_WRITE_PASSAGES&&Date.now()-work.since<VECTOR_WRITE_MS)return outcome;}
      const kept=[];for(const window of list){const row=have.get(window.key);if(row&&row.codes.length===(kept[0]?.codes.length??row.codes.length))kept.push({...row,mark:window.mark,place:window.place});}
      await revoked();if(await host.epoch(sid)!==epoch)return 'skip';
      const record=SessionPassages.pack(kept,{sessionId:sid,space,basis:work.basis,complete:outcome==='done'}),policy=await host.enabled();
      const written=await exclusive(async()=>{await revoked();const current=await currentManifest(sid);if(current===malformedManifest||current?.generation!==work.generation)return false;
        if(kept.length)await write(sid,VECTOR_FILE,record,VECTOR_BYTES,policy,checkPaused);else await removeOwned(sid,[VECTOR_FILE],checkPaused);return true;});
      if(!written){st.fresh.delete(sid);return 'skip';}
      work.unsaved=0;work.since=Date.now();if(outcome==='done')st.fresh.delete(sid);if(passages.has(sid,space))passages.put(sid,SessionPassages.unpack(record,sid,space));return outcome;
    }
    const encodeRevoked=Object.freeze({backgroundEncodeRevoked:true});
    async function encodeUnit(serial){
      const st=backgroundState,encode=st.encode;checkPaused();
      // 运行时没就绪时不在 run 链里等它加载(那会把点名的建索引挡在后面):有 descriptor 的宿主只发一次不等的预热、稍后再来;
      // 没有 descriptor 的宿主(夹具)才走一次有界 prepare。
      let descriptor=typeof host.encoder.descriptor==='function'?host.encoder.descriptor():undefined;
      if(descriptor===undefined){try{descriptor=await host.encoder.prepare({scopeId:BACKGROUND_SCOPE,deadline:Date.now()+1000});}catch{descriptor=null;}checkPaused();}
      else if(descriptor?.available!==true){try{const task=host.encoder.prewarm?.();if(task&&typeof task.catch==='function')task.catch(()=>{});}catch{}}
      // 运行时还在加载:2 s 后再看;起不来/已关:30 s 后再试(运行时自己有故障退避);Gemma 研究路径不落持久向量。
      if(descriptor?.available!==true||typeof descriptor.modelFingerprint!=='string'||!descriptor.modelFingerprint){const loading=['loading','warming','cold','starting'].includes(descriptor?.state);encode.stall=String(descriptor?.reason||descriptor?.state||'unavailable');st.encodePriority.clear();st.state='idle';return {again:true,delay:loading?2000:30000,retryLater:true};}
      const model=descriptor.modelFingerprint;if(encode.model!==model){encode.model=model;encode.cursor=0;st.encoded.clear();}
      if(encode.cursor===0){encode.passSerial=serial;encode.order=null;}
      // 152 L4:每次 encodeSession 都要重读清单与分片、扫一遍正文、整份重写 vectors.json;片长按实测批成本放宽到 8 批,
      // 让一次扫描摊到多条窗口上。批间让路(读租约、点名读、yieldRequested)不变,前台最多等一条窗口。
      const batchCost=typeof host.encoder.estimateEncodingBudget==='function'?Number(host.encoder.estimateEncodingBudget('document',1)):NaN;
      st.state='encoding';const sliceEnd=Date.now()+(Number.isFinite(batchCost)?Math.max(BACKGROUND_SLICE_MS,Math.min(2000,Math.ceil(batchCost*8))):BACKGROUND_SLICE_MS);
      try{
        const catalog=await bgCatalog();if(!Array.isArray(catalog)||catalog.some(sid=>!valid(sid)))throw fail('catalog_invalid');
        const present=new Set(catalog);
        // 一条会话编一段:done/skip 记账(sequence + 模型),partial 下一片接着编,stop(运行时忙/不可用)整片收工稍后再来。
        const one=async sid=>{const sequence=host.sourceSequence(sid),mark=st.encoded.get(sid);if(mark&&mark.sequence===sequence&&mark.model===model&&(!(mark.tries<3)||mark.until>Date.now()))return 'done';
          let outcome;try{outcome=await encodeSession(sid,model,sliceEnd,sequence);}catch(error){if(error?.code==='session_fulltext.paused'||error===encodeRevoked)throw error;outcome='skip';}
          // Not prepared is remembered as such. It is tried again a little later (not with every question), three times at most, and
          // anew when its text index is written.
          if(outcome==='done')st.encoded.set(sid,{sequence,model});else if(outcome==='skip'){st.encoded.set(sid,{sequence,model,tries:(mark?.sequence===sequence&&mark.model===model&&mark.tries||0)+1,until:Date.now()+BACKGROUND_ENCODE_RETRY_MS});encode.done=false;}return outcome;};
        // 请求点名的几条(刚建完索引的)先编。
        // 152 L4:点名编码同样让给在飞的读租约(与下面目录循环一致)。修前请求建完索引就把会话点名,后台与这次请求同时编同一批窗口、争同一个 worker。
        for(const sid of [...st.encodePriority]){checkPaused();if(!present.has(sid)){st.encodePriority.delete(sid);continue;}if(readers>0&&!st.urgent)return {again:false,idleWait:(st.again=true)};const outcome=await one(sid);
          if(outcome==='stop'){st.encodePriority.clear();st.state='idle';return {again:true,delay:2000,retryLater:true};}if(outcome!=='partial')st.encodePriority.delete(sid);if(Date.now()>=sliceEnd||outcome==='partial')return {again:true,delay:BACKGROUND_GAP_MS};}
        // 新的在前:整库要准备几个小时,最近聊的先能按意思找到。
        const order=encode.order||=await recentFirst(catalog);
        while(encode.cursor<order.length){checkPaused();if(!present.has(order[encode.cursor])){encode.cursor++;continue;}if(readers>0&&!st.urgent)return {again:false,idleWait:(st.again=true)};if(st.priority.size)return {again:true,delay:0};if(yieldRequested())return {again:true,delay:BACKGROUND_BUSY_RETRY_MS};if(!st.urgent&&typeof host.idle==='function'&&host.idle()!==true)return {again:true,delay:BACKGROUND_BUSY_RETRY_MS};
          const outcome=await one(order[encode.cursor]);
          if(outcome==='stop'){st.state='idle';return {again:true,delay:2000,retryLater:true};}
          if(outcome!=='partial')encode.cursor++;
          if(Date.now()>=sliceEnd)break;
        }
        if(encode.cursor>=order.length){encode.cursor=0;encode.serial=encode.passSerial;encode.stall=null;st.state='idle';return preparationPassed(st,catalog);}
        return {again:true,delay:BACKGROUND_GAP_MS};
      }catch(error){if(error===encodeRevoked){st.encodePriority.clear();st.state='idle';return {again:false};}if(error?.code==='session_fulltext.paused'){st.state='paused';return {again:false};}throw error;}
      finally{if(st.state==='encoding')st.state='idle';}
    }
    async function restorePause(context){const phase=savedPhase(await read(null,'state.json',1024));persistedPhase=phase;paused=phase==='paused';return coverage(context);}
    return Object.freeze({step,prepare,resetPreparation,preparationComplete,search,revalidate,mutationState,coverage,restorePause,literalOf:result=>{const proof=searchProofs.get(result);if(!proof)throw fail('disclosure_changed');return {literal:proof.literal,stoppedAt:proof.stoppedAt,/* read before, and written to since then */rereading:[...proof.rereading],/* everything that counts as unread in this answer */waiting:[...proof.pendingIds],cut:proof.cutThread};},invalidate:(sid,deleted=false)=>{const finish=beginMutation();clearCanonicalCaches();/* 4A 复审 F3:排着队的删除让后台在下一个检查点让出 run 链 */invalidatesQueued++;let queued=true;const dequeue=()=>{if(queued){queued=false;invalidatesQueued--;}};return run(async()=>{dequeue();/* 150 S14:只忘这一条会话的向量(修前整表清空) */passages.evict(sid);backgroundState.fresh.delete(sid);for(const map of [backgroundState.checked,backgroundState.encoded,backgroundState.skipped])map.delete(sid);clearCanonicalCaches();preparationProgress.clear();coverageProofs.delete(sid);await purge(sid);}).finally(()=>{dequeue();finish();if(backgroundState.started&&!deleted)backgroundKick();});},pause:()=>{paused=true;clearCanonicalCaches();clearPassages();return run(()=>state('paused'));},resume:()=>{paused=false;return run(()=>state('idle')).then(value=>{if(backgroundState.started)backgroundKick({force:true});return value;});},isPaused,
      beginRead,pendingOf:result=>[...(searchProofs.get(result)?.pendingIds||[])],backgroundKick,backgroundDrain,backgroundTick,backgroundStatus,backgroundComplete,clearVectors:clearPassages,vectorsCached:()=>passages.size(),related,
      setMaintenancePaused:value=>{const next=value===true;/* 2C 复审建议 4:暂停期间不保证盘上的 _fulltext-index-v1 没有变过;进出维护各推一次 mutationSerial,沿用 manifest 的捷径与 13as 的 index_changed 判据都因此失效重读。 */if(next!==maintenancePaused){mutationSerial++;/* 3F:维护可能重写或删掉 state.json,确知的盘上 phase 一并作废,下一次写前重读。 */persistedPhase=undefined;}const leaving=maintenancePaused&&!next;maintenancePaused=next;clearCanonicalCaches();/* 4A:维护可能重封或改写向量文件,解码缓存作废;后台核账全部重来。 */clearPassages();if(next||leaving){backgroundState.checked.clear();backgroundState.encoded.clear();backgroundState.encode.done=false;backgroundState.lexical.full=true;}if(leaving&&backgroundState.started)backgroundKick();},busy:()=>building,pending:()=>maintenanceChain});
  }
  return Object.freeze({SCHEMA,CHARS,OVERLAP,SHARD_BYTES,sources,create,canonicalCacheSize:()=>SLICE_CACHE.entries.size});
})(require('node:fs/promises'),require('node:path'),require('node:crypto'));

// Committed upload references select the original attachment face. A stored
// path or a preview supplied with the message does not authorize a file read.
function createSessionFullTextAttachmentSource() {
  const textName=/\.(txt|md|markdown|json|js|ts|tsx|jsx|py|ps1|bat|cmd|csv|tsv|xml|svg|html|css|yaml|yml|ini|log)$/i;
  const documentName=/\.(pdf|docx|docm|dotx|pptx|pptm|xlsx|xlsm|odt|ods|odp)$/i;
  const isDocument=reference=>typeof reference?.name==='string'&&documentName.test(reference.name);
  const pathKey=value=>process.platform==='win32'?value.toLowerCase():value;
  const revision=value=>crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
  const stamp=stat=>['dev','ino','size','mtimeNs','ctimeNs','nlink'].map(key=>String(stat[key]));
  async function select(reference) {
    if(!reference||typeof paths.uploads!=='string')return null;
    const {id,name,size}=reference;
    if(typeof id!=='string'||!/^file_[a-f0-9]{16}$/.test(id)||typeof name!=='string'||!name.length||name.length>200
      ||name!==path.win32.basename(name)||sanitizeFsSegmentName(name)!==name||/[. ]$/.test(name)
      ||/^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(name)||!Number.isSafeInteger(size)||size<0)return null;
    const document=isDocument(reference);
    if(!document&&!textName.test(name))return null;
    const cap=document?8*1024*1024:256*1024;
    if(size>cap||document&&!(await MediaImageHooks.availability?.())?.available)return null;
    const root=path.resolve(paths.uploads);
    const directory=path.join(root,id),file=path.join(directory,name);
    try {
      for(const folder of [root,directory]){
        const stat=await fsp.lstat(folder);
        if(!stat.isDirectory()||stat.isSymbolicLink()||pathKey(await fsp.realpath(folder))!==pathKey(folder))return null;
      }
      const stat=await fsp.lstat(file,{bigint:true});
      if(!stat.isFile()||stat.isSymbolicLink()||stat.nlink!==1n||stat.size!==BigInt(size)
        ||pathKey(await fsp.realpath(file))!==pathKey(file))return null;
      return {file,stat,revision:revision(['plain-v1',file,...stamp(stat)]),document};
    }catch(error){
      if(['ENOENT','ENOTDIR','EACCES','EPERM'].includes(error?.code))return null;
      throw error;
    }
  }
  async function extract(name,bytes,document) {
    if(document){
      const result=await FileVisualIo.protectedDocument(name,{as:'text'},null,undefined,bytes);
      if(result.ok===true)return {text:result.content};
      return ['reader_unavailable','document_read_timeout','document_read_failed'].includes(result.code)?{deferred:true}:null;
    }
    const text=decodeTextFileBytes(bytes);
    return /[\u0000-\u0008\u000B\u000E-\u001F\u007F-\u009F\uFFFD]/u.test(text)?null:{text};
  }
  async function read(reference,expected) {
    const selected=await select(reference);
    if(!selected||selected.revision!==expected.revision)return null;
    let result;
    if(reference.size===0) {
      result={text:''};
    } else if(typeof MediaImageHooks.readLocalMediaFile==='function') {
      try {
        result=await MediaImageHooks.readLocalMediaFile(selected.file,undefined,
          bytes=>extract(reference.name,bytes,selected.document),{expectedStat:selected.stat});
      }catch(error){
        if(['ENOENT','privacy.image_source_alias','privacy.image_source_invalid','privacy.image_source_changed','privacy.image_source_limit'].includes(error?.code))return null;
        throw error;
      }
    }
    return (await select(reference))?.revision===selected.revision?result:null;
  }
  return Object.freeze({select,read,isDocument});
}

// Explicit production composition. No timer, route switch, directory creation,
// key creation or background indexing occurs merely by loading this module.
// A reviewed caller must supply destination-scope disclosure, including the
// reference itself. Model and UI consumers must bind their real existing scope.
let sessionFullTextOwner = null;
function bindSessionFullTextIndex(disclosure) {
  const names=['scope','authorize','assertAuthorized','project','assertScope'];
  if(sessionFullTextOwner)throw Object.assign(Error('session_fulltext.already_bound'),{code:'session_fulltext.already_bound'});
  if(!disclosure||Object.keys(disclosure).some(name=>!names.includes(name)&&!['authorizedEpoch','authorizedEmpty','headTextsInScope','passOver','restrictedCatalog'].includes(name))||names.some(name=>typeof disclosure[name]!=='function')||['authorizedEpoch','authorizedEmpty','headTextsInScope','passOver','restrictedCatalog'].some(name=>disclosure[name]!==undefined&&typeof disclosure[name]!=='function'))
    throw Object.assign(Error('session_fulltext.scope_binding_required'),{code:'session_fulltext.scope_binding_required'});
  const projection=Object.fromEntries([...names,...['authorizedEpoch','authorizedEmpty','headTextsInScope','passOver'].filter(name=>disclosure[name])].map(name=>[name,disclosure[name]])),source=createSessionFullTextSource();
  const instance=SessionFullTextIndex.create({...projection,root:()=>paths.sessions,keys:workDataKeys,writeJson:atomicWriteJson,
    validSessionId:safeSessionId,noise:sessionSearchRowIsNoise,terms:retrievalTerms,
    ...(typeof paths.uploads==='string'?{attachmentSource:createSessionFullTextAttachmentSource()}:{}),
    enabled:async()=>{const config=await readConfig();return WorkDataRootHooks.mode?WorkDataRootHooks.mode(config.workDataEncryptionV1):config.workDataEncryptionV1===true;},
    epoch:source.epoch,scan:source.scan,sourceSequence:source.sequence,
    // 151 阶段 4A:后台建索引与持久向量。配置每片现读(索引关/暂停/语义关即停);空闲 = 没有在飞的回合;片经维护准入;
    // 编码只给非管家会话(管家线程不进线程搜索);运行时没就绪时搜索不等它。
    vectors:true,backgroundPolicy:async()=>{const config=await readConfig();return {index:config.sessionSearchIndexV1!==false&&config.sessionSearchIndexPausedV1!==true,semantic:process.env.RUYI_DISABLE_SEMANTIC!=='1'&&config.semanticRetrievalV1!==false};},
    idle:()=>typeof turnSettlers==='undefined'||turnSettlers.size===0,busy:()=>typeof activeAgentRuns!=='undefined'&&activeAgentRuns.size>0,sourceSerial:typeof sessionFullTextSourceSerial==='function'?sessionFullTextSourceSerial:undefined,
    admit:work=>typeof WorkDataMaintenanceHooks.fresh==='function'?WorkDataMaintenanceHooks.fresh('session-fulltext-index',work):WorkDataMaintenanceHooks.run('session-fulltext-index',work),
    headTexts:async sid=>{const selected=await source.inspect(sid);return selected?SessionPassages.headTexts(sessionMeta(selected.head,null,{committedOnly:true})):[];},
    recentFirst:async ids=>{const dated=await Promise.all(ids.map(async sid=>({sid,at:await fsp.stat(sessionPath(sid)).then(stat=>stat.mtimeMs,()=>0)})));return dated.sort((x,y)=>y.at-x.at).map(row=>row.sid);},
    modelLifecycle:()=>typeof SemanticRuntimeTransportProof==='undefined'?null:SemanticRuntimeTransportProof.lifecycle(),
    backgroundEligible:async sid=>{const selected=typeof source.inspect==='function'?await source.inspect(sid):null;return !!selected&&selected.head?.kind!=='steward'&&selected.head?.rawKind!=='steward';},
    ...(typeof SemanticRuntimeHooks!=='undefined'&&typeof SemanticRuntimeHooks.encode==='function'?{encoder:SemanticRuntimeHooks,semanticReady:()=>typeof SemanticRuntimeHooks.descriptor!=='function'||SemanticRuntimeHooks.descriptor()?.available===true,semanticWarm:()=>{const task=SemanticRuntimeHooks.prewarm?.();if(task&&typeof task.catch==='function')task.catch(()=>{});}}:{}),
    // 4A 复审 F1:后台只用全目录(从不用请求范围的 restrictedCatalog)。
    backgroundCatalog:()=>fullCatalog(),
    catalog:async()=>{
      const restricted=disclosure.restrictedCatalog?.();if(restricted!==null&&restricted!==undefined)return restricted;
      return fullCatalog();
    }});
  async function fullCatalog(){
      let entries;try{entries=await fsp.readdir(paths.sessions,{withFileTypes:true});}catch(error){if(error.code==='ENOENT')return [];throw error;}
      const ids=[],physical=new Set(),pattern=process.platform==='win32'?/^([A-Za-z0-9_-]{1,64})\.json$/i:/^([A-Za-z0-9_-]{1,64})\.json$/;
      for(const entry of entries){const match=pattern.exec(entry.name);if(!match||safeSessionId(match[1])!==match[1])continue;
        const key=process.platform==='win32'?match[1].toLowerCase():match[1];
        if(!entry.isFile()||entry.isSymbolicLink()||physical.has(key))throw Object.assign(Error('session_fulltext.catalog_invalid'),{code:'session_fulltext.catalog_invalid'});
        physical.add(key);ids.push(match[1]);
      }
      return ids.sort();
  }
  const admitted=work=>WorkDataMaintenanceHooks.run('session-fulltext-index',work);
  sessionFullTextOwner=instance;
  // 运行时缓存失效(换模型、语义开关)时向量解码缓存一并作废;注册表只存弱引用,实例活着它就在。
  if(typeof SemanticRuntimeHooks!=='undefined'&&typeof SemanticRuntimeHooks.registerCache==='function')SemanticRuntimeHooks.registerCache(instance.clearVectors);
  return Object.freeze({beginRead:instance.beginRead,pendingOf:instance.pendingOf,backgroundKick:instance.backgroundKick,backgroundDrain:instance.backgroundDrain,backgroundStatus:instance.backgroundStatus,search:instance.search,related:instance.related,revalidate:instance.revalidate,literalOf:instance.literalOf,mutationState:instance.mutationState,coverage:instance.coverage,resetPreparation:instance.resetPreparation,preparationComplete:instance.preparationComplete,prepare:(context,options)=>admitted(()=>instance.prepare(context,options)),
    restorePause:context=>admitted(()=>instance.restorePause(context)),step:(limit,context)=>admitted(()=>instance.step(limit,context)),
    pause:()=>admitted(()=>instance.pause()),resume:()=>admitted(()=>instance.resume()),
    invalidate:(id,deleted)=>admitted(()=>instance.invalidate(id,deleted))});
}
if(typeof SessionFullTextHooks!=='undefined')Object.assign(SessionFullTextHooks,{
  bind:bindSessionFullTextIndex,
  maintenanceState:()=>({pending:sessionFullTextOwner?[sessionFullTextOwner.pending()]:[],active:Number(!!sessionFullTextOwner?.busy())}),
  maintenancePause:()=>{if(!sessionFullTextOwner)return null;sessionFullTextOwner.setMaintenancePaused(true);return true;},
  maintenanceResume:saved=>{if(saved&&sessionFullTextOwner)sessionFullTextOwner.setMaintenancePaused(false);},
});

if(typeof SemanticPolicyConsumers!=='undefined')SemanticPolicyConsumers.add('session');
