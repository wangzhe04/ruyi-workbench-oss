import { count, positive, frameRange, timedLayer } from './hyperlink-model.js';
import { gestures } from './hyperlink-sequence-model.js';

const maxMs=86400000;
const actions=['step','pause',...gestures];
const initialBudget={generations:0,candidates:0,reviews:0,repairs:0,auditions:1,frameSteps:0};
export const beatIssues=['short','long','order','outside','duration'];

// Only source boundaries retained by this layer are selectable. A viewport
// may crop the displayed bar but cannot move a cue to the viewport edge.
export function beatEdges(layer) {
  if (!timedLayer(layer) || !count(layer.atMs) || !frameRange(layer.inMs,layer.outMs,maxMs) ||
      layer.atMs+layer.outMs-layer.inMs>maxMs) return [];
  const seen=new Set(),rows=[];
  for (const cue of layer.cues) {
    if (seen.has(cue.index) || cue.sourceStartMs>=layer.outMs || cue.sourceEndMs<=layer.inMs) return [];
    seen.add(cue.index);
    for (const edge of ['start','end']) {
      const pos=edge==='start'?cue.sourceStartMs:cue.sourceEndMs;
      if (pos<layer.inMs || pos>layer.outMs) continue;
      rows.push({cueIndex:cue.index,edge,cueMs:layer.atMs+pos-layer.inMs});
    }
  }
  return rows;
}

const sameKeys=(a,b)=>a && typeof a==='object' && !Array.isArray(a) &&
  Object.keys(a).length===Object.keys(b).length && Object.entries(b).every(([k,v])=>a[k]===v);

function phaseInput(action,hand,frames,activity) {
  const seconds=frames/30;
  if (action==='pause') return {activity:'idle',seconds};
  // A legacy proposal explicitly requested walking with one landing.
  // Preserve its existing checks when resuming against an older host.
  if (action==='step') return {activity:activity==='walk'?'walk':'step',seconds,stepsMin:1,stepsMax:1};
  return {activity:'interaction',seconds,gesture:action,...(hand?{hand}:{})};
}

function matchesPhase(p,expected) {
  if (!p || typeof p!=='object' || Array.isArray(p)) return false;
  const {criteria,...fields}=p;
  const {stepsMin,stepsMax,...intent}=expected;
  return sameKeys(fields,intent) &&
    (stepsMin===undefined?criteria===undefined:sameKeys(criteria,{stepsMin,stepsMax}));
}

// Reconstruct the editable draft solely from the chosen actions and the
// local, verified clock. Never copy arbitrary brief parameters, source text,
// returned tool requests or credentials into the preflight editor.
export function checkedBeats(p,head,layer,input) {
  if (!p || !positive(head?.revision) || p.revision!==head.revision || p.latestRevision!==head.revision ||
      p.mode!=='dialogue' || input?.mode!==p.mode || !timedLayer(layer) || p.precision!==layer.precision ||
      p.cueLayer!==layer.index || p.cueLayer!==input.cueLayer || p.cueRef!==layer.ref || p.cueSha256!==layer.sha256 ||
      !Array.isArray(input.beats) || input.beats.length<2 || input.beats.length>8 ||
      !Array.isArray(p.beats) || p.beats.length!==input.beats.length || !frameRange(p.startMs,p.endMs,maxMs) ||
      p.frames!==Math.round((p.endMs-p.startMs)*30/1000) || p.frames>900 || p.endMs-p.startMs>30000 ||
      (input.startMs!==undefined && p.startMs!==input.startMs) || (input.endMs!==undefined && p.endMs!==input.endMs) ||
      !Array.isArray(p.brief?.phases) || p.brief.transition!==5 || !sameKeys(p.brief.budget,initialBudget)) return null;
  const edges=beatEdges(layer),phases=[],beats=[];
  if (input.endMs===undefined) {
    const tail=Math.max(...layer.cues.map(c=>Math.min(c.sourceEndMs,layer.outMs)))+layer.atMs-layer.inMs;
    const entireEnd=!layer.partial && layer.sourceWindowMs?.[1]===layer.outMs;
    if (p.endMs<tail || p.endMs>layer.atMs+layer.outMs-layer.inMs || entireEnd && p.endMs!==tail) return null;
  }
  for (const [i,ask] of input.beats.entries()) {
    const source=edges.find(e=>ask && e.cueIndex===ask.cueIndex && e.edge===ask.edge);
    const b=p.beats[i];
    if (!b || !source || !actions.includes(ask.action)) return null;
    const hand=gestures.includes(ask.action) && ask.action!=='look-up'?ask.hand??'right':undefined;
    const offset=ask.offsetMs??0;
    const target=source.cueMs+offset;
    const frame=Math.round((target-p.startMs)*30/1000);
    const error=p.startMs+Math.round(frame*1000/30)-target;
    if (!Number.isSafeInteger(offset) || Math.abs(offset)>60000 || target<p.startMs || target>=p.endMs ||
        !i && input.startMs===undefined && target!==p.startMs ||
        ask.hand!==undefined && !['left','right'].includes(ask.hand) || !hand && ask.hand!==undefined ||
        b.cueIndex!==source.cueIndex || b.edge!==source.edge || b.cueMs!==source.cueMs ||
        b.offsetMs!==offset || b.targetMs!==target || b.sourceFrame!==frame || b.errorMs!==error ||
        b.action!==ask.action || b.hand!==hand || !positive(b.endFrame) ||
        b.endFrame!==(i===p.beats.length-1?p.frames:p.beats[i+1]?.sourceFrame) ||
        b.endFrame-frame<30 || b.endFrame-frame>300) return null;
    if (!i && target>p.startMs) {
      if (frame<30 || frame>300) return null;
      phases.push(phaseInput('pause',undefined,frame));
    }
    phases.push(phaseInput(ask.action,hand,b.endFrame-frame,p.brief.phases[phases.length]?.activity));
    beats.push({...source,action:ask.action,hand,offsetMs:offset,targetMs:target,
      sourceFrame:frame,endFrame:b.endFrame,errorMs:error});
  }
  if (phases.length>8 || p.brief.phases.length!==phases.length ||
      !phases.every((row,i)=>matchesPhase(p.brief.phases[i],row))) return null;
  const stepCount=beats.filter(b=>b.action==='step').length;
  if (stepCount?!sameKeys(p.brief.criteria,{stepsMin:stepCount,stepsMax:stepCount}):p.brief.criteria!==undefined) return null;
  return {beats,phases,stepCount,frames:p.frames,startMs:p.startMs,endMs:p.endMs,precision:p.precision,
    cueLayer:layer.index,revision:head.revision};
}

export function beatDraft(plan) {
  return {active:true,plan,drafts:{beats:plan.phases.map(p=>({...p}))},
    fields:{preset:'beats',effort:'stock',auditions:initialBudget.auditions,transition:5,
      ...(plan.stepCount?{wholeStepsMin:plan.stepCount,wholeStepsMax:plan.stepCount}:{})}};
}
