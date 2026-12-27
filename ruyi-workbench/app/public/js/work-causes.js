// Why a job made nothing, in plain words, and whether to try again makes sense. The record holds a code (src/04jyh and
// docs/components/findings-v1), the words are here. A code that nobody knows is no reason: then one can only ask.
import { hasTranslation, t } from './i18n.js';
import { plain, positive } from './work-names.js';

const gigabytes=mib=>(mib/1024).toFixed(1)+' GB';
export function causeText(row) {
  if (row?.state==='invalid') return t(row.cause?.code==='artifact_changed'?'works.cause.changed':'works.state.invalid');
  if (row?.state==='unknown') return t('works.cause.lost');
  const {code,value,limit,unit}=row?.cause||{};
  if (code==='gpu_memory' && positive(value) && positive(limit) && unit==='MiB') return t('works.cause.gpu_memory_of',{free:gigabytes(value),need:gigabytes(limit)});
  if (code==='quality_rejected' && positive(value) && value>1) return t('works.cause.quality_rejected_of',{n:value});
  const key='works.cause.'+code;
  // A component that ships by itself says it in its own words.
  return typeof code==='string' && hasTranslation(key)?t(key):plain(row?.reason,300) || t('works.cause.none');
}
// The same request can go well another time: there is room again, it is its turn, or chance does better. It cannot where the
// computer lacks something or the same amount runs out of time again, and nobody knows where no reason was given.
const again=new Set(['gpu_memory','gpu_out_of_memory','gpu_busy','gpu_queue_full','gpu_queue_busy','disk_full','quality_rejected','worker_not_started','worker_never_started','worker_stopped']);
export const canRepeat=row=>row?.state==='failed' && again.has(row.cause?.code);
const job=row=>plain(row?.jobId,64) || plain(row?.run,32).slice(0,8);
// Words for the message box. Nothing starts by itself.
export const againDraft=(row,name)=>t('hl.making.againDraft',{name,job:job(row),said:plain(row?.work?.said,160)?t('hl.making.againSaid',{said:plain(row.work.said,160)}):''}).replace(/ {2,}/g,' ');
export const whyDraft=(row,name)=>t('hl.making.whyDraft',{name,job:job(row)});
