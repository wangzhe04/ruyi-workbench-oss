// Ruyi HyperLink: what a work is called, what is different about it, and which words of the person it came from.
// A name and the line about the difference are labels (04ju): the tool that makes something takes them along (`rlinkWork`),
// they stay here and no component sees them, and a name that the person gave is never written over. Records hold neither
// names nor words. They only say in which thread and round a work was made, and the words are looked up there.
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
    return [rest,given(rlinkWork)];
  }

  // ---- a name out of what the person said, without asking anybody ----
  const han=/\p{Script=Han}/u, cuts=/[，。！？；：、,!?;:\n\r…「」『』“”"()（）【】]+|\.(?=\s|$)/u;
  const polite=/^(?:请问|请|麻烦(?:你|您)?|劳驾|能不能|可不可以|你|您|帮(?:我们|我|忙)?|给(?:我们|我)|替我|我们?|咱们?|还|也|就|再|先|然后|接着|最后|现在|想要|想|要|需要|希望|的.{1,10}?(?=做|来|画|配|写|生成))/u;
  const amount='(?:[一两二三四五六七八九十几\\d]+\\s*)?(?:个|只|段|张|套|条|版|种|次|首|句|组|份|幅)';
  const making=new RegExp('^(?:生成|制作|来|做|画|配|写|弄|搞|加|要|换|出|录|念)(?:出)?\\s*(?='+amount+')','u'), one=/^(?:一\s*)?(?:个|只|段|张|套|条|版|种|次|首|组|份|幅)(?!人)/u;
  const agreed=/^(?:(?:第?[一二三四五六七八九十\d]+|这|那)(?:个|种|版|张|段|条)?)?(?:就|都|很|挺|比较|更)?(?:好|不错|可以|行|对|喜欢|满意|嗯|继续|开始|谢谢|ok|good|nice|great|go on|thanks?)(?:的|了|多了|啊|看)?$/iu;
  const opening=/^(?:please|can|could|would|you|i|i'd|we|want|need|like|to|give|get|make|create|generate|do|draw|record|now|then|also|and|another|one|more|a|an|the|some|me|us|let's|first|next|it|this|that)\b\s*/i;
  const closing=/(?:\s+(?:a|an|the|of|and|or|with|to|for|in|on|at|from))+$/i;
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
  const parts=text=>sentence(typeof text==='string'?text.slice(0,400).replace(nowhere,' ').replace(/[\r\n]+/g,'。'):'',400).split(cuts).map(part=>part.trim()).filter(Boolean);
  const fromWords=text=>{ for (const part of parts(text)) { const name=agreed.test(part)?'':short(part); if (says(name)) return name; } return ''; };
  // What is spoken is called by its beginning, as it is written.
  const spoken=text=>{ const first=parts(text)[0]||''; return han.test(first)?[...first].slice(0,8).join(''):first.split(/\s+/).slice(0,4).join(' ').slice(0,28); };
  const stem=file=>{ const name=sentence(typeof file==='string'?file.replace(/\.[A-Za-z0-9]{1,5}$/,'').replace(/_+/g,' '):'',40); return says(name)?name:''; };

  // ---- the works of one folder ----
  // labels(row,a) gives the label of a work. `said` (13bq) looks up the words of the person for these rows, by run: {words,
  // thread}. Only the page
  // has it: what somebody said in one thread is not for a model in another. Rows are [{row,a}], `a` is missing where a job
  // has no file yet. Returns a function (row,a) -> {name, by, n, change, said, from: {ref, name, n}}, or nothing for a work
  // that nobody named. Where it was made from is what the record proves, and otherwise what the call said.
  const keyOf=(row,a)=>a?a.ref:'job:'+row.run;
  async function called(works,labels,said) {
    const words=said?await said(works.map(({row})=>row)):new Map(), out=new Map(), seen=new Map(), files=new Map();
    const made=({row})=>row.created||row.updated||0, place=({a})=>Number(/:(\d+)$/.exec(a?.ref||'')?.[1]||0);
    for (const work of [...works].sort((x,y)=>made(x)-made(y) || x.row.run.localeCompare(y.row.run) || place(x)-place(y))) {
      if (work.a?.path) files.set([work.row.profile,work.a.path,work.a.sha256].join('|'),work.a.ref);
      const {row,a}=work, label=labels(row,a), {words:told='',thread=row.thread||''}=words.get(row.run)||{}, file=stem(a?.name);
      const name=label?.name || file || fromWords(told);
      const known={...(name?{name,by:label?.name?label.by:file?'file':'said'}:{}),...(label?.change?{change:label.change}:{}),...(told?{said:sentence(told,160)}:{})};
      const source=row.sources?.[0], from=files.get([row.profile,source,row.sourceHashes?.[source]].join('|')) || label?.from;
      if (from && from!==a?.ref) known.from={ref:from};
      if (!Object.keys(known).length) continue;
      // The second of the same name in a thread gets a number. Several people of one scene are one work, and so are two
      // records of one file.
      if (name && a) {
        const like=[row.profile,thread,name.normalize('NFKC').toLowerCase()].join('|'), own=a.performer?row.jobId||row.run:a.path?a.path+'|'+a.sha256:a.ref, all=seen.get(like)||new Map();
        seen.set(like,all);
        if (!all.has(own)) all.set(own,all.size+1);
        if (all.get(own)>1) known.n=all.get(own);
      }
      out.set(keyOf(row,a),known);
    }
    for (const {from} of out.values()) if (from) { const {name,n}=out.get(from.ref)||{}; Object.assign(from,name?{name}:{},n?{n}:{}); }
    return (row,a)=>out.get(keyOf(row,a));
  }
  // Everything that can be found about a work in its name, with the words that the page shows for a kind (`titles`).
  function findable(work,row,a,titles) {
    const shown=titles && typeof titles==='object' && !Array.isArray(titles)?[row.operation,a?.kind,a?.type?.split('.')[0]].filter(key=>key && Object.hasOwn(titles,key)).map(key=>sentence(titles[key],40)):[];
    return [work?.name,work?.n,work?.change,work?.said,a?.name,...shown,...(a?.candidate && shown.length && titles.candidate?[sentence(titles.candidate,40),a.candidate]:[])].filter(Boolean);
  }
  // Asked for by its name and number, as the page writes it ("挥手 2"), it is that one and not every other with a 2 somewhere.
  function exactly(query,found,workOf) {
    const wanted=typeof query==='string'?query.trim().toLowerCase():'', hits=/\S\s\d{1,3}$/.test(wanted)?found.filter(row=>{ const work=workOf(row); return work?.n && (work.name+' '+work.n).toLowerCase()===wanted; }):[];
    return hits.length?hits:found;
  }
  return Object.freeze({exactly,argument,given,stored,apart,fromWords,spoken,stem,says,called,findable});
})();
