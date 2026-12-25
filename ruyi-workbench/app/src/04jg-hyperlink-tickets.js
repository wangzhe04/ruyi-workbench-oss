// Ruyi HyperLink: controlled work in bounded steps.
// A plan names its ceilings. Every step is one ticket, and one ticket pays for one submission. The journal of a plan is
// a chain of immutable files, so neither a restart nor a second session can spend a step twice or reset a budget.
// What a step does and when a plan is finished is decided by the module that owns the plan.
const HyperLinkTickets=(()=>{
  const {schema,sha,short,problem,damaged,delivered}=HyperLinkReceipts;
  const drafts=new Map(), held=new Map(), locks=new Map();
  const isId=v=>typeof v==='string' && /^[a-f0-9]{64}$/.test(v);
  const count=(v,max)=>Number.isInteger(v) && v>=0 && v<=max;
  const stable=v=>JSON.stringify(v,(_,x)=>x && typeof x==='object' && !Array.isArray(x)?
    Object.fromEntries(Object.keys(x).sort().map(k=>[k,x[k]])):x);
  const hash=v=>sha(stable(v));
  // Key order may change across MCP, Python and JSON. The order of a list must not.
  function same(a,b) {
    if (a===b) return true;
    if (!a || !b || typeof a!=='object' || typeof b!=='object' || Array.isArray(a)!==Array.isArray(b)) return false;
    const keys=Object.keys(a);
    return keys.length===Object.keys(b).length && keys.every(k=>Object.hasOwn(b,k) && same(a[k],b[k]));
  }
  const only=(v,names)=>!!v && typeof v==='object' && !Array.isArray(v) && Object.keys(v).every(k=>names.includes(k));

  // How a step came to be allowed: on its card by the user or by the steward, by an earlier yes for the whole thread, or by
  // the permission mode without a question. Kept with the step. A version that does not know the field reads the journal all
  // the same, because the checksum covers whatever is there.
  const agreements=Object.freeze(['card','steward','thread','mode']);

  // A plan that nobody has started yet. It is kept for a quarter of an hour in this process only.
  function remember(id,value) {
    const now=Date.now();
    for (const [key,x] of drafts) if (now>=x.expires && !held.has(key) || key===id) drafts.delete(key);
    while (drafts.size>=64) drafts.delete([...drafts.keys()].find(key=>!held.has(key))||drafts.keys().next().value);
    drafts.set(id,{value,expires:now+15*60*1000});
  }
  function recall(id) {
    const draft=drafts.get(id);
    return draft && (held.has(id) || draft.expires>Date.now())?draft.value:undefined;
  }
  // A step that waits for the user keeps its plan, however long that takes. Returns what ends the wait: from then on the
  // quarter of an hour runs anew. A plan that is forgotten already does not come back.
  function hold(id) {
    let waits=true;
    if (recall(id)===undefined) drafts.delete(id);
    held.set(id,(held.get(id)||0)+1);
    return ()=>{
      if (!waits) return;
      waits=false;
      if (held.get(id)>1) held.set(id,held.get(id)-1); else held.delete(id);
      const draft=drafts.get(id);
      if (draft) draft.expires=Date.now()+15*60*1000;
    };
  }

  // counters: the names of what is counted. maxima(plan) and budget(plan) give the ceilings, whole(plan) checks its shape.
  function book({dir,ctx,studio,module,read,counters,maxSteps,maxima,budget,whole,spec}) {
    const identity=studio?.identity, scopeOf=owner=>sha(stable([dir,owner,ctx.session?.id||'']));
    const invalid=(message,extra)=>problem('brief',message,extra);
    const zero=()=>Object.fromEntries(counters.map(k=>[k,0]));
    const name=(id,step)=>'brief-'+id+'-'+String(step).padStart(2,'0')+'.json';
    const identify=(plan,scope=scopeOf(identity))=>hash({scope,plan});
    const lookup=async run=>{
      const row=await read(dir,run+'.json');
      return row?.run===run && row.profile===module.id && studio.owns(row)?row:null;
    };
    // A request that already has a journal keeps it, also one from before the identity changed. Its budget stays spent.
    async function journal(plan) {
      for (const owner of studio.names) {
        const id=identify(plan,scopeOf(owner));
        if (await fsp.lstat(path.join(dir,name(id,1))).catch(()=>null)) return id;
      }
      return identify(plan);
    }
    async function records(id,first,entries) {
      const used=zero(), history=[];
      let current=first, prev=id, ended=false, scope=scopeOf(identity);
      // Refuse holes in a damaged journal. No budget reset after a process
      // restart, a cancelled submit or an ambiguous provider response.
      const claims=(entries||await fsp.readdir(dir)).filter(f=>f.startsWith('brief-'+id+'-') && f.endsWith('.json'));
      if (claims.length>maxSteps) return;
      for (let n=1;n<=claims.length;n++) {
        const claim=await read(dir,name(id,n));
        if (!claim || claim===damaged) return;
        // The first step says whose journal this is. The checksums bind every later one to it.
        if (n===1) {
          if (!studio.owns(claim)) return;
          scope=scopeOf(claim.identity);
        }
        if (claim.scope!==scope || claim.briefId!==id ||
          claim.step!==n || claim.prev!==prev || !isId(claim.checksum) || !isId(claim.fingerprint)) return;
        const {checksum,...body}=claim;
        if (checksum!==hash(body) || claim.run!==short(claim.identity+'/'+claim.jobId) ||
            claim.jobId!==module.keyed(short([id,n,claim.fingerprint].join('/')))) return;
        if (n===1) current=claim.plan;
        if (!current || identify(spec(current),scope)!==id || !whole(current)) return;
        const most=maxima(current), limits=budget(current);
        for (const k of counters) {
          if (!count(claim.cost?.[k],most[k])) return;
          used[k]+=claim.cost[k];
          if (used[k]>limits[k]) return;
        }
        const row=await lookup(claim.run);
        if (row && row.jobId!==claim.jobId || ended) return;
        if (!delivered(row)) ended=true;
        history.push({claim,row});
        prev=checksum;
      }
      if (!current) current=recall(id);
      if (!current || identify(spec(current),scope)!==id) return;
      return {plan:current,history,used,prev,scope};
    }
    // The next step as a ticket. `binding` and `request` are what the signature covers besides the step itself.
    function propose({id,step,prev,stage,tool,binding,request,required,cost}) {
      const signature=hash({step,id,prev,tool,stage,...binding,request});
      return {next:{tool,arguments:{...required,rlinkBrief:{id,step,signature}}},cost:{...zero(),...cost}};
    }
    const wellFormed=ticket=>only(ticket,['id','step','signature']) && isId(ticket.id) && isId(ticket.signature) &&
      Number.isInteger(ticket.step) && ticket.step>=1 && ticket.step<=maxSteps;
    // A status call with the ticket of a step may only ask for the job of that step, or for the one the plan waits for.
    async function resume(state,ticket,input,decide) {
      const saved=state.history[ticket.step-1]?.claim;
      if (!saved || saved.signature!==ticket.signature || !only(input,['id','wait'])) return invalid('Resume the exact pending job.');
      if (saved.jobId!==input.id) {
        const {output}=await decide(ticket.id,state);
        if (output.stage!=='resume' || output.next?.arguments.id!==input.id || !same(output.next.arguments.rlinkBrief,ticket))
          return invalid('Resume the exact pending job or its matching preview.');
      }
      return null;
    }
    // The caller sends the proposed arguments. Repeating a setting the plan fills in by itself changes nothing.
    function mismatch(required,given,expanded,belongs) {
      const extra=Object.keys(given).filter(k=>!Object.hasOwn(required,k) && !same(given[k],expanded[k]));
      const missing=Object.keys(required).filter(k=>!Object.hasOwn(given,k));
      const changed=Object.keys(required).filter(k=>Object.hasOwn(given,k) && !same(given[k],required[k]));
      if (!extra.length && !missing.length && !changed.length) return null;
      const list=(label,keys)=>keys.length?' '+label+': '+keys.slice(0,12).map(k=>k.slice(0,40)).join(', ')+'.':'';
      const early=extra.filter(k=>belongs.includes(k));
      return invalid('The controlled step accepts only its proposed arguments. Nothing was submitted. Send next.arguments from the brief as they are, '+
        'or leave out rlinkBrief to use your own settings.'+(early.length?' Settings such as '+early.join(', ')+' belong inside brief when it is made.':'')+
        list('Remove',extra)+list('Restore',changed)+list('Add',missing));
    }
    // Binds a step to one job id. `reserve` spends it: an exclusive file, written before anything is sent.
    // `plan(state)` works the step out again on the journal as it is at that moment.
    function claim({state,ticket,tool,expanded,cost,plan}) {
      const {id,step}=ticket, fingerprint=hash({tool,args:expanded});
      if (state.history.some(e=>e.claim.fingerprint===fingerprint)) return invalid('This operation was already attempted. Inspect the previous evidence.');
      const idempotencyKey=short([id,step,fingerprint].join('/'));
      const jobId=module.keyed(idempotencyKey);
      const body={schema,scope:state.scope,identity,step,briefId:id,tool,fingerprint,signature:ticket.signature,prev:state.prev,
        jobId,run:short(identity+'/'+jobId),cost,...(step===1?{plan:state.plan}:{}),...(agreements.includes(ctx.agreed?.how)?{agreed:ctx.agreed.how}:{})};
      const receipt={...body,checksum:hash(body)};
      const reserve=async()=>runKeyedChain(locks,path.join(dir,id),async()=>{
        const fresh=await records(id);
        if (!fresh || fresh.prev!==state.prev || hash(fresh.plan)!==hash(state.plan))
          return invalid('Budget changed before submission. Recheck the brief.',{step:'expired'});
        const final=await plan(fresh);
        if (!final.expanded || hash(final.expanded)!==hash(expanded))
          return invalid('Inputs changed before submission. Nothing sent.',{step:'changed'});
        const file=path.join(dir,name(id,step));
        let handle;
        try {
          ctx.signal?.throwIfAborted();
          handle=await fsp.open(file,'wx',0o600);
          await handle.writeFile(JSON.stringify(receipt),'utf8');
          await handle.sync();
          drafts.delete(id);
        } catch {
          return invalid('Could not reserve a unique durable budget slot. No engine work was submitted.',{step:'expired'});
        } finally { await handle?.close(); }
      });
      return {ok:true,expanded:{...expanded,idempotencyKey},reserve,compact:true};
    }
    return {identity,invalid,zero,hash,lookup,journal,records,propose,wellFormed,resume,mismatch,claim};
  }
  return Object.freeze({isId,stable,remember,hold,book,clear:()=>{ drafts.clear(); held.clear(); }});
})();
