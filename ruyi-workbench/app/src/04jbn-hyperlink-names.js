// Ruyi HyperLink: what a work is called, what is different about it, and which words of the person it came from.
// A name and the line about the difference are labels (04ju): the tool that makes something takes them along (`rlinkWork`),
// they stay here and no component sees them, and a name that the person gave is never written over. Records hold neither
// names nor words. They only say in which thread and round a work was made, and the words are looked up there (04jbm says
// which of them are the person's own).
const HyperLinkNames=(()=>{
  const {sentence}=HyperLinkFindings, reference=/^rlink:[a-f0-9]{32}:\d{1,3}$/;
  // The argument, as every tool that makes something shows it to a model. It is part of each request, so it is short.
  const argument=Object.freeze({type:'object',description:'For the user: name (what it is, 2-8 characters in their words), change (short, what differs from the last one), from (its ref).'});
  // What says nothing about a work: a number, the name of a tool or of a component, "take 3".
  const plain=/^(?:候选|动作|作品|版本|编号|声音|音频|图片|图像|视频|文件|新建|未命名|take|clip|version|candidate|work|sound|audio|voice|speech|image|picture|img|photo|video|file|output|result|test|tmp|untitled)?[\s_-]*\d*$|^[a-z]+(?:_[a-z0-9]+)+$/iu;
  const hidden=/[\u00ad\u200b-\u200f\u2060\ufeff]/g;
  const says=name=>!!name.replace(hidden,'').trim() && !plain.test(name) && !RuyiHyperLinkModules.ids().includes(name.toLowerCase());
  // What a call says about its work, or nothing. Whatever else stands there is left out. A person (`own`) may call it anything.
  function given(value,own=false) {
    if (!value || typeof value!=='object' || Array.isArray(value)) return null;
    const name=sentence(value.name,40), change=sentence(value.change,80), from=typeof value.from==='string' && reference.test(value.from)?value.from:'';
    const out={...((own?name.replace(hidden,'').trim():says(name))?{name}:{}),...(change?{change}:{}),...(from?{from}:{})};
    return Object.keys(out).length?out:null;
  }
  // The same, as it is read back from the catalog.
  function stored(work) {
    const read=given(work,work?.by==='user'), hide=work?.hidden===true;
    return read || hide?{...read,...(read?.name?{by:work.by==='user'?'user':'model'}:{}),...(hide?{hidden:true}:{})}:null;
  }
  // The arguments of a call without the label, and the label.
  function apart(input) {
    if (!input || typeof input!=='object' || !Object.hasOwn(input,'rlinkWork')) return [input,null];
    const {rlinkWork,...rest}=input;
    return [rest,given(loose(rlinkWork))];
  }
  // Weaker models send the label as a text of JSON or as the bare name.
  function loose(value) {
    if (typeof value!=='string') return value;
    if (!/^\s*\{/.test(value)) return {name:value};
    try { return JSON.parse(value); } catch { return null; }
  }

  // ---- a name out of what the person said, without asking anybody ----
  const han=/\p{Script=Han}/u, cuts=/[，。！？；：、,!?;:\n\r…「」『』“”"()（）【】]+|\.(?=\s|$)/u;
  const polite=/^(?:请问|请|麻烦(?:你|您)?|劳驾|能不能|可不可以|你|您|帮(?:我们|我|忙)?|给(?:我们|我)|替我|我们?|咱们?|还|也|就|再|先|然后|接着|最后|现在|想要|想|要|需要|希望|的.{1,10}?(?=做|来|画|配|写|生成))/u;
  const amount='(?:[一两二三四五六七八九十几\\d]+\\s*)?(?:个|只|段|张|套|条|版|种|次|首|句|组|份|幅)';
  const making=new RegExp('^(?:生成|制作|来|做|画|配|写|弄|搞|加|要|换|出|录|念)(?:出)?\\s*(?='+amount+')','u'), one=/^(?:一\s*)?(?:个|只|段|张|套|条|版|种|次|首|组|份|幅)(?!人)/u;
  const agreed=/^(?:(?:第?[一二三四五六七八九十\d]+|这|那)(?:个|种|版|张|段|条)?)?(?:就|都|很|挺|比较|更)?(?:好|不错|可以|行|对|喜欢|满意|嗯|继续|开始|谢谢|ok|good|nice|great|go on|thanks?)(?:的|了|多了|啊|看)?$/iu;
  const opening=/^(?:please|can|could|would|you|i|i'd|we|want|need|like|to|give|get|make|create|generate|do|draw|record|now|then|also|and|another|one|more|a|an|the|some|me|us|let's|first|next|it|this|that)\b\s*/i;
  const closing=/(?:\s+(?:a|an|the|of|and|or|with|to|for|in|on|at|from))+$/i;
  // Without the opening, but with the amount: "再来一个跑步" is "一个跑步".
  const bare=part=>{ let text=part.trim(), before; do { before=text; text=text.replace(polite,'').replace(making,'').trim(); } while (text!==before && text); return text; };
  function short(part) {
    let text=part.trim(), before;
    if (han.test(text)) {
      do { before=text; text=text.replace(polite,'').replace(making,'').replace(one,'').trim(); } while (text!==before && text);
      return [...text].slice(0,8).join('').replace(/(?:的|了|吧|一下|看看|和|在|把|跟)+$/u,'');
    }
    do { before=text; text=text.replace(opening,''); } while (text!==before && text);
    return text.split(/\s+/).slice(0,4).join(' ').slice(0,28).replace(closing,'').trim();
  }
  const nowhere=/```[\s\S]*?(?:```|$)|https?:\S+|[A-Za-z]:\\\S+|\S*\w[\\/]\w\S*/g;   // code, addresses and paths
  const flat=text=>{ const all=typeof text==='string'?text.slice(0,2000):''; return sentence((/[`\\/]/.test(all)?all.replace(nowhere,' '):all).replace(/[\r\n]+/g,'。'),2000); }, parts=text=>flat(text).split(cuts).map(part=>part.trim()).filter(Boolean);
  // A part that asks for one thing: "再来一个跑步", "now make a bow".
  const counted=/^(?:一\s*)?(?:个|只|段|张|套|条|版|种|次|首|组|份|幅)(?!人)/u, countedToo=/^(?:(?:please|can|could|would|you|i|want|need|make|create|give|do|draw|now|then|next|also|and|me|us)\s+)*(?:an?|one|another)\s/i;
  const asks=part=>counted.test(bare(part)) || countedToo.test(part);
  // In a long message the part that asks for something comes first, before what is told about the game.
  const fromWords=text=>{ const all=parts(text); for (const part of all.length>3?[...all.filter(asks),...all]:all) { const name=agreed.test(part)?'':short(part); if (says(name) && !agreed.test(name)) return name; } return ''; };
  // The things that one message lists, by name and in its order: "a wave, a bow and a run", "three moves: wave, bow, run". Nothing
  // where it asks for one thing.
  const several=/(?:[两二三四五六七八九十几多\d]|一[些套组批])\s*(?:个|只|段|张|套|条|版|种|次|首|组|份|幅|句)?(?!人)|\b(?:two|three|four|five|six|some|several|few)\b/iu;
  function listed(text) {
    const chunks=flat(text).split(/[，。！？；,!?;]|\.(?=\s|$)/u).map(chunk=>chunk.trim()).filter(Boolean), names=things=>things.map(part=>part.trim()).filter(part=>part && !several.test(part)).map(short);
    const each=names(parts(text).flatMap(part=>part.split(/(?:和|跟|与|以及|还有)(?=再?(?:来|做)?一?(?:个|只|段|张|首|句))|\s+and\s+(?=(?:an?|one|another)\s)/u)).filter(asks));
    const row=chunks.map((chunk,i)=>{ const [,head='',body]=/^(?:(.*)[:：])?(.*)$/u.exec(chunk); return body.includes('、') && (several.test(head || chunks[i-1] || '') || asks(body) || chunks.length===1 && !head)?names(body.split(/、|以及|还有|和|跟|与/u)):[]; }).find(found=>found.length>1)||[];
    const all=row.length>each.length?row:each;
    return all.length>1?all:[];
  }
  // What is spoken is called by its beginning, as it is written.
  const spoken=text=>{ const first=parts(text)[0]||''; return han.test(first)?[...first].slice(0,8).join(''):first.split(/\s+/).slice(0,4).join(' ').slice(0,28); };
  const stem=file=>{ const name=sentence(typeof file==='string'?file.replace(/\.[A-Za-z0-9]{1,5}$/,'').replace(/_+/g,' '):'',40); return says(name)?name:''; };

  // ---- the works of one folder ----
  // labels(row,a) gives the label of a work. `said` (13bq) looks up the words of the person for these rows, by run: {words,
  // thread, round, title}. Rows are [{row,a,making}]: `a` is missing where a job has no file yet, `making` is false for a job that
  // leaves no work. `reader` is the thread of the model that asks, and nothing for the page: what somebody said in one thread
  // is not for a model in another, but it is counted, so that both mean the same work by "挥手 2". Returns a function (row,a) ->
  // {name, by, n, change, said, from: {ref, name, n}, elsewhere, again}, or nothing for a work that nobody named. Where it was
  // made from is what the record proves, and otherwise what the call or the message said.
  const keyOf=(row,a)=>a?a.ref:'job:'+row.run, jobOf=row=>row.jobId||row.run, same=(...key)=>key.join('|').normalize('NFKC').toLowerCase();
  async function called(works,labels,said,reader) {
    const words=said?await said(works.map(({row})=>row)):new Map(), out=new Map(), seen=new Map(), taken=new Set();
    const maker=new Map(), rounds=new Map(), named=new Map(), jobs=new Map(), heard=new Map(), madeOf=(row,file)=>maker.get([row.profile,file,row.sourceHashes?.[file]].join('|'));
    const made=({row})=>row.created||row.updated||0, place=({a})=>Number(/:(\d+)$/.exec(a?.ref||'')?.[1]||0);
    const all=[...works].sort((x,y)=>made(x)-made(y) || x.row.run.localeCompare(y.row.run) || place(x)-place(y)).map(({row,a,making})=>{
      const {words:told='',thread=row.thread||'',round=row.round,title=''}=words.get(row.run)||{}, at=thread && round?thread+'|'+round:'', label=labels(row,a), job=jobOf(row);
      if (a?.path) maker.set([row.profile,a.path,a.sha256].join('|'),{ref:a.ref,job});
      if (label?.name) taken.add(same(row.profile,thread,label.name));
      if (at && making!==false) { if (!rounds.has(at)) rounds.set(at,new Map()); if (!rounds.get(at).has(job)) rounds.get(at).set(job,{row}); }
      return {row,a,label,told,thread,title,at,job};
    });
    // A name out of the words of a round. One sentence can ask for several things, and a wrong name is worse than none: with
    // several jobs there is only one where the sentence lists as many things. A job that failed, and one that goes on from
    // another job of the same round, are no thing of their own.
    const within=(row,at)=>(row.sources||[]).map(file=>madeOf(row,file)).find(from=>from && from.job!==jobOf(row) && rounds.get(at)?.has(from.job));
    function fromRound(own,at,job) {
      if (!heard.has(own)) heard.set(own,{things:listed(own),name:fromWords(own)});
      const roots=[...rounds.get(at)||[]].filter(([,{row}])=>!within(row,at)), {things,name}=heard.get(own);
      if (!things.length) return roots.filter(([,{row}])=>!['failed','cancelled','unknown','invalid'].includes(row.state)).length>1?'':name;
      return things.length===roots.length && things.every(says) && roots.every(([,one],i)=>one.row.operation===roots[0][1].row.operation && (!i || made(one)>made(roots[i-1][1])))?things[roots.findIndex(([id])=>id===job)]||'':'';
    }
    const hidden=(by,origin)=>reader!==undefined && by==='said' && origin!==reader;
    for (const {row,a,label,told,thread,title,at,job} of all) {
      const {own,from:about,changes,wish,redo,foreign}=PageSentences.meant(told), proven=madeOf(row,row.sources?.[0])?.ref, file=stem(a?.name), base=within(row,at);
      // Nobody named it: another try is called like the one that failed, a change like the work that was changed.
      const like=redo?jobs.get(redo.job) || {name:says(redo.name)?redo.name:'',by:'said',origin:thread}:changes?named.get(about):base && named.get(base.ref);
      const name=label?.name || file || like?.name || (changes || foreign || base?'':fromRound(own,at,job)), by=label?.name?label.by:file?'file':like?.name?like.by:'said', origin=!label?.name && like?.origin || thread;
      const show=name && !hidden(by,origin), change=label?.change || (about && wish && !hidden('said',thread)?sentence(own,80):''), from=proven || label?.from || about;
      const known={...(show?{name,by:by==='said' && like?.name?'source':by}:{}),...(change?{change}:{}),...(own && reader===undefined?{said:sentence(own,160)}:{}),...(from && from!==a?.ref?{from:{ref:from}}:{}),
        ...(redo && reader===undefined?{again:redo.job}:{}),...(reader===undefined?title?{elsewhere:sentence(title,40)}:{}:show && thread && thread!==reader?{elsewhere:true}:{})};
      // The search looks into more of the words than the page shows. They do not go along with the work.
      if (own && reader===undefined) Object.defineProperty(known,'words',{value:own});
      // The second of the same name in a thread gets a number, and no title is given twice. Several people of one scene are one
      // work, and so are two records of one file.
      let n;
      if (name && a) {
        const like=same(row.profile,thread,name), own=a.performer?job:a.path?a.path+'|'+a.sha256:a.ref, all=seen.get(like)||new Map();
        seen.set(like,all);
        if (!all.has(own)) { let next=Math.max(0,...all.values())+1; while (next>1 && taken.has(like+' '+next)) next++; all.set(own,next); }
        if (all.get(own)>1) n=all.get(own);
      }
      if (show && n) known.n=n;
      if (a) named.set(a.ref,{name,by,origin,n});
      for (const id of [job,row.run.slice(0,8)]) if (!jobs.has(id)) jobs.set(id,{name,by,origin});
      if (Object.keys(known).length) out.set(keyOf(row,a),known);
    }
    for (const {from} of out.values()) { const {name,by,origin,n}=from && named.get(from.ref)||{}; if (name && !hidden(by,origin)) Object.assign(from,{name},n?{n}:{}); }
    return (row,a)=>out.get(keyOf(row,a));
  }
  // The name as the page writes it, and what a model is told of a work.
  const title=work=>work?.name?work.name+(work.n>1?' '+work.n:''):'';
  function told(work) {
    if (!work) return undefined;
    const {change,from}=work, name=title(work);
    return {...(name?{name}:{}),...(change?{change}:{}),...(from?{from:{ref:from.ref,...(from.name?{name:title(from)}:{})}}:{}),...(work.elsewhere?{elsewhere:work.elsewhere}:{})};
  }
  // Everything that can be found about a work in its name, with the words that the page shows for a kind (`titles`).
  function findable(work,row,a,titles) {
    const shown=titles && typeof titles==='object' && !Array.isArray(titles)?[row.operation,a?.kind,a?.type?.split('.')[0]].filter(key=>key && Object.hasOwn(titles,key)).map(key=>sentence(titles[key],40)):[];
    return [work?.name,work?.n,work?.change,work?.words,a?.name,...shown,...(a?.candidate && shown.length && titles.candidate?[sentence(titles.candidate,40),a.candidate]:[])].filter(Boolean);
  }
  // Asked for by its name and number, as the page writes it ("挥手 2"), it is that one and not every other with a 2 somewhere.
  // For a model the one of its own thread is meant first.
  function exactly(query,found,workOf) {
    const wanted=typeof query==='string'?query.trim().toLowerCase():'', hits=/\S\s\d{1,3}$/.test(wanted)?found.filter(row=>title(workOf(row)).toLowerCase()===wanted):[], near=hits.filter(row=>workOf(row).elsewhere!==true);
    return near.length?near:hits.length?hits:found;
  }
  return Object.freeze({exactly,argument,given,loose,stored,apart,fromWords,spoken,stem,says,called,title,told,findable});
})();
