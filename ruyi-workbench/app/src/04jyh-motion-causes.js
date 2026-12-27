// Motion: why a job failed, as a code. The engine names the cause itself in its newer versions (`cause`). Older ones only
// have a sentence, and the sentences told apart here are those of the engine, word for word. A sentence is never kept: it
// can hold a path or a piece of the request.
const RuyiMotionCauses=(()=>{
  const said=[['gpu_memory',/GPU preflight: (\d+) MiB free, (\d+) \+ (\d+) MiB/],['gpu_busy',/^GPU busy/],['gpu_queue_full',/^GPU queue full/],['cuda_unavailable',/^CUDA requested but unavailable/],
    ['gpu_out_of_memory',/out of memory/i],['disk_full',/No space left|could write nothing more/],['quality_rejected',/^Motion did not meet the numerical thresholds/],
    ['worker_not_started',/^Worker startup failed/],['worker_never_started',/^This job never started/],['prompt_batch_failed',/^Prompt batch failed/]];
  const codes={'motion.worker_stopped':'worker_stopped','motion.prompt_batch_timeout':'prompt_batch_timeout'};
  function read(result) {
    const error=typeof result?.error==='string'?result.error:'', own=HyperLinkFindings.causeOf(result?.cause), tries=result?.quality?.attempts?.length;
    const [code,hit]=(own?[own.code]:said.map(([code,rule])=>[code,rule.exec(error)]).find(([,hit])=>hit)) || [Object.hasOwn(codes,result?.code)?codes[result.code]:tries?'quality_rejected':''];
    if (!code) return undefined;   // nobody knows, and the record says nothing
    return {...(own || {code}),...(hit?.[3]?{value:Number(hit[1]),limit:Number(hit[2])+Number(hit[3]),unit:'MiB'}:{}),...(code==='quality_rejected' && tries>0?{value:tries}:{})};
  }
  return Object.freeze({read});
})();
