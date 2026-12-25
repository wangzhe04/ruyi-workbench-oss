// Names, references, clocks and transfer files that every module shares. Knows no module and no tool.
// Bounded receipt projections. No tool arguments, paths or untrusted text become actions.
export const runId = value => typeof value === 'string' && /^[a-f0-9]{32}$/.test(value);
export const digest = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
export const refRun = ref => typeof ref === 'string' && /^rlink:([a-f0-9]{32}):\d{1,3}$/.exec(ref)?.[1];
export const count = n => Number.isSafeInteger(n) && n >= 0;
export const positive = n => count(n) && n > 0;
export const trackName = name => typeof name === 'string' && /^[a-z][a-z0-9_-]{0,39}$/.test(name);
export const rows = (items, limit = 40) => Array.isArray(items) ? items.slice(0, limit) : [];
// One line of a component: no control characters, no direction marks, never longer than `size`.
export const plain=(value,size=80)=>typeof value==='string'
  ? value.replace(/[\u0000-\u001f\u007f\u200b-\u200f\u2028-\u202e\u2066-\u2069]+/g,' ').replace(/\s+/g,' ').trim().slice(0,size) : '';

// Only suggest a name. The visible page of tracks can be incomplete and the
// caller must still check the target revision before enabling any save.
export function copyTrackName(value,tracks) {
  const names=new Set(rows(tracks,80).map(row=>row?.track));
  names.add(value);
  for (let i=1;i<=names.size+1;i++) {
    const suffix=i===1?'_copy':'_copy'+i;
    const name=value.slice(0,40-suffix.length)+suffix;
    if (!names.has(name)) return name;
  }
}

export function frameRange(start, end, frames) {
  return count(start) && positive(end) && start < end && end <= frames;
}

// The visible window may clip a cue. Align to its original start/end,
// never to the edge of the current viewport. Keep decoder chunks coarse.
export function cuePlacement(motion,layer,cue,edge,picked) {
  if (!motion || !layer || !cue || !positive(motion.fps) || !count(motion.atMs) ||
      !count(motion.inMs) || !positive(motion.outMs) || !count(layer.atMs) || !count(layer.inMs) ||
      !['start','end'].includes(edge)) return null;
  const source=edge==='start' ? cue.sourceStartMs : cue.sourceEndMs;
  if (!count(source) || source<layer.inMs || source>layer.outMs) return null;
  const atMs=layer.atMs+source-layer.inMs;
  const min=Math.ceil(motion.inMs*motion.fps/1000);
  let max=Math.ceil(motion.outMs*motion.fps/1000)-1;
  if (motion.sourceWindowMs?.[1]===motion.outMs && positive(motion.sourceFrames?.[1])) max=Math.min(max,motion.sourceFrames[1]-1);
  if (!count(min) || !count(max) || min>max) return null;
  const retained=Boolean(picked && picked.ref===motion.ref && digest(picked.sha256) &&
    picked.sha256===motion.sha256 && count(picked.frame) && picked.frame>=min && picked.frame<=max);
  const suggested=Math.floor((atMs-motion.atMs+motion.inMs)*motion.fps/1000);
  const frame=retained ? picked.frame : Math.min(max,Math.max(min,suggested));
  return {min,max,frame,retained,atMs};
}

// The part of a type before the first dot says what it is: `audio.speech` of a voice component is a sound.
export const mediaKind=type=>typeof type==='string'?type.split('.')[0]:'';
export const cuePrecisions=Object.freeze(['word','segment','cue','chunk','energy']);
// One clock per source type. In particular, energy in a WAV does not
// establish any dialogue, and silence offers no anchor in this window.
// Only a component that speaks itself knows its sentences and words to the millisecond.
export function timedLayer(layer) {
  const type=mediaKind(layer?.type), p=layer?.precision;
  return (type==='subtitle' && p==='cue' || type==='transcript' && p==='chunk' || type==='audio' && p==='energy' ||
      ['word','segment'].includes(p) && ['audio','video','transcript','subtitle'].includes(type)) &&
    count(layer.index) && layer.index<48 && !!refRun(layer.ref) && digest(layer.sha256) &&
    Array.isArray(layer.cues) && layer.cues.length>0 && layer.cues.length<=32 &&
    (layer.cueCount==null || count(layer.cueCount) && layer.cueCount>=layer.cues.length) &&
    layer.cues.every(c=>count(c?.index) && frameRange(c.startMs,c.endMs,86400000) &&
      frameRange(c.sourceStartMs,c.sourceEndMs,86400000));
}

export function alignedEdit(reply,head,motion,layer,anchor) {
  return reply?.revision===head.revision && reply.motionRef===motion.ref && reply.cueRef===layer.ref &&
    reply.latestRevision===head.revision && reply.motionSha256===motion.sha256 && reply.cueSha256===layer.sha256 &&
    reply.sourceFrame===anchor.sourceFrame && reply.cueIndex===anchor.cueIndex && reply.edge===anchor.edge &&
    reply.motionIndex===anchor.motionIndex && reply.cueLayer===anchor.cueLayer && reply.manual===true &&
    count(reply.frameMs) && count(reply.cueMs) && reply.frameMs-reply.cueMs===anchor.offsetMs &&
    timedLayer(layer) && reply.precision===layer.precision &&
    reply.fromMs===(anchor.move==='motion' ? motion.atMs : layer.atMs) &&
    count(reply.fromMs) && count(reply.toMs) && reply.deltaMs===reply.toMs-reply.fromMs &&
    reply.move===anchor.move && reply.offsetMs===anchor.offsetMs;
}

// Accept only the events the timeline service can derive from a cue. The
// server recomputes the complete proposal and compares its digest on save.
export const cueEvents=Object.freeze({start:'voice_start',pause:'voice_pause',gesture:'gesture',end:'voice_end'});
export const soundEvents=Object.freeze({start:'sound_start',pause:'sound_pause',gesture:'gesture',end:'sound_end'});
export function validSuggestion(reply,head,layer,motion,options) {
  if (!reply || !positive(head?.revision) || reply.revision!==head.revision || reply.latestRevision!==head.revision ||
      !digest(reply.proposalId) || !refRun(layer?.ref) || !digest(layer.sha256) || reply.cueRef!==layer.ref ||
      reply.cueSha256!==layer.sha256 || !timedLayer(layer) || reply.precision!==layer.precision ||
      !count(layer.index) || layer.index>=48 || reply.cueLayer!==layer.index || !Array.isArray(reply.items) ||
      !count(reply.total) || !positive(head.layers) || head.layers>48 || !Array.isArray(reply.affected) ||
      reply.items.length!==Math.min(48-head.layers,reply.total) || reply.partial!==(reply.total>reply.items.length) ||
      !['events','motion'].includes(reply.mode) || !frameRange(reply.startMs,reply.endMs,86400000) ||
      !count(reply.pauseMs) || reply.pauseMs<100 || reply.pauseMs>5000 ||
      ['cueLayer','mode','startMs','endMs','pauseMs'].some(key=>reply[key]!==options?.[key])) return false;
  const seen=new Set(), events=reply.precision==='energy'?soundEvents:cueEvents;
  for (const row of reply.items) {
    if (!row || !Object.hasOwn(events,row.kind) || events[row.kind]!==row.event || !count(row.cueIndex) ||
        !frameRange(row.startMs,row.endMs,86400000) || !count(row.atMs) ||
        row.atMs<reply.startMs || row.atMs>=reply.endMs || seen.has(row.event+'/'+row.atMs)) return false;
    if (row.kind==='start' && row.atMs!==row.startMs ||
        row.kind==='pause' && (row.atMs!==row.endMs || !count(row.pauseMs) || row.pauseMs<options.pauseMs) ||
        row.kind==='gesture' && row.atMs!==Math.floor((row.startMs+row.endMs)/2) ||
        row.kind==='end' && row.atMs!==row.endMs-1) return false;
    seen.add(row.event+'/'+row.atMs);
  }
  const shift=reply.shift;
  if (options.mode==='events') return !shift && !reply.affected.length;
  return !!shift && count(motion?.index) && motion.index!==layer.index && motion.index===options.motionIndex &&
    motion.index===shift.motionIndex && refRun(motion.ref) && shift.motionRef===motion.ref &&
    digest(motion.sha256) && shift.motionSha256===motion.sha256 && positive(motion.fps) &&
    shift.sourceFrame===(options.sourceFrame??Math.ceil(motion.inMs*motion.fps/1000)) && count(shift.sourceFrame) &&
    shift.sourceFrame*1000>=motion.inMs*motion.fps && shift.sourceFrame*1000<motion.outMs*motion.fps &&
    shift.fromMs===motion.atMs && count(shift.fromMs) && count(shift.toMs) &&
    shift.toMs+motion.outMs-motion.inMs<=86400000 && shift.deltaMs===shift.toMs-shift.fromMs &&
    (shift.deltaMs===0 ? reply.affected.length===0 : reply.affected.length===1 && reply.affected[0]===motion.index);
}

export const manifestBytes = 60*1024;
const namedFields = (value,names) => value && typeof value==='object' && !Array.isArray(value) &&
  Object.keys(value).every(key=>names.includes(key));
function canonical(value,depth=0) {
  if (depth>12) throw Error('manifest depth');
  if (Array.isArray(value)) return '['+value.map(item=>canonical(item,depth+1)).join(',')+']';
  if (value && typeof value==='object') return '{'+Object.keys(value).sort()
    .map(key=>JSON.stringify(key)+':'+canonical(value[key],depth+1)).join(',')+'}';
  return JSON.stringify(value);
}

// Reject unrelated documents and damaged files before posting anything. The
// project service still validates every field and rechecks every binding.
export async function checkedManifest(data) {
  try {
    if (!namedFields(data,['schema','track','revision','assets','layers','primary','anchor','checksum']) ||
        data.schema!=='ruyi.hyperlink.selection.v1' || !trackName(data.track) || !positive(data.revision) ||
        data.revision>999999999 || !digest(data.checksum) || !Array.isArray(data.assets) ||
        !data.assets.length || data.assets.length>48 || !Array.isArray(data.layers) ||
        !data.layers.length || data.layers.length>48) return false;
    const token=v=>typeof v==='string' && /^[a-z][a-z0-9_.-]{0,47}$/.test(v);
    for (const [index,a] of data.assets.entries()) {
      if (!namedFields(a,['key','type','role','sha256','profile','bytes','fps','frames','joints','skeleton','fidelity','candidate','sourceKey',
        'sourceSha256','sourceStart','sourceEnd','sourceFps','frameAligned','durationMs','width','height','studioPath','audioSha256','timingSha256']) ||
        a.key!=='a'+(index+1) || !digest(a.sha256) || !positive(a.bytes) || !token(a.type) || !token(a.role) ||
        // Any component, like the server: it need not be installed here.
        typeof a.profile!=='string' || !/^[a-z0-9][a-z0-9-]{0,39}$/.test(a.profile)) return false;
      if (a.candidate!==undefined && (a.profile!=='motion' || !positive(a.candidate) || a.candidate>12)) return false;
      if (a.sourceKey!==undefined) {
        const parent=data.assets.find(row=>row?.key===a.sourceKey);
        if (a.profile!=='motion' || a.type!=='video' || a.role!=='preview' || parent?.profile!=='motion' ||
            parent.type!=='motion.clip' || parent.role!=='master' || a.sourceSha256!==parent.sha256 ||
            a.sourceFps!==parent.fps || a.sourceEnd>parent.frames ||
            a.candidate!=null && a.candidate!==parent.candidate) return false;
      }
    }
    const keys=new Set(data.assets.map(a=>a.key));
    if (!keys.has(data.primary) || !data.layers.some(l=>l?.key===data.primary)) return false;
    for (const l of data.layers) {
      if (!count(l?.atMs) || !token(l.lane)) return false;
      if (l.event!==undefined) {
        if (!namedFields(l,['lane','event','atMs']) || !token(l.event)) return false;
      } else if (!namedFields(l,['key','lane','atMs','inMs','outMs','dependsOn']) || !keys.has(l.key)) return false;
    }
    if (data.anchor!==undefined && !namedFields(data.anchor,['motionIndex','sourceFrame','cueLayer','cueIndex','edge','offsetMs','move'])) return false;
    const {checksum,...body}=data;
    const encoder=new TextEncoder();
    if (encoder.encode(JSON.stringify(data)).byteLength>manifestBytes) return false;
    const bytes=await crypto.subtle.digest('SHA-256',encoder.encode(canonical(body)));
    return Array.from(new Uint8Array(bytes),v=>v.toString(16).padStart(2,'0')).join('')===checksum;
  } catch { return false; }
}

export function bindSelection(manifest,reply) {
  if (!reply?.ready || !digest(reply.selection?.digest) || !Array.isArray(reply.items) ||
      reply.items.length!==manifest.assets.length) return null;
  const bindings={};
  for (const [i,row] of reply.items.entries()) {
    const a=manifest.assets[i];
    if (row?.state!=='bound' || row.key!==a.key || row.sha256!==a.sha256 || row.type!==a.type || !refRun(row.ref)) return null;
    bindings[a.key]=row.ref;
  }
  const {run,ref,digest:hash}=reply.selection;
  if (!runId(run) || run!==refRun(ref) || ref!==bindings[manifest.primary]) return null;
  return {run,ref,digest:hash,manifest,bindings};
}

// The only text a card of any module may put on the clipboard: a reference that names this very file.
export function refText(source) {
  return source?.kind==='ref' && refRun(source.ref) && digest(source.sha256) &&
    source.item?.ref===source.ref && source.item.sha256===source.sha256?source.ref:null;
}

// Arguments that put a file of any module on a timeline: alone on a new one, or as one more layer of the current version.
export function trackPlace(row,track,head,{atMs=0,lane='media',outMs}={}) {
  if (!runId(row?.run) || refRun(row.ref)!==row.run || !digest(row.digest) || !trackName(track) || !count(atMs) || !count(head?.revision) ||
      head.revision!==head.latestRevision) return null;
  const long=positive(outMs)?{outMs}:{};
  if (!head.revision) return {track,run:row.run,ref:row.ref,digest:row.digest,expectedRevision:0,layers:[{ref:row.ref,atMs:0,lane:'main',...long}]};
  if (!digest(head.digest) || !runId(head.run) || head.run!==refRun(head.ref)) return null;
  return {track,run:head.run,ref:head.ref,digest:head.digest,expectedRevision:head.revision,preserveLayers:true,addLayer:{ref:row.ref,atMs,lane,...long}};
}
