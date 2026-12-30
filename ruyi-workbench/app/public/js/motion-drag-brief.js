// Copyable description only. Work selection stays in work-reference.js. Never serialize a work, a row or a label.
import { angleLimits, createList, longestList, longestReach, parts, scopes, validBezier } from './motion-drag-model.js';
import { limits } from './motion-stage-data.js';

const integer=(n,max)=>Number.isSafeInteger(n) && n>=0 && n<=max;
const vector=p=>Array.isArray(p) && p.length===3 && [0,1,2].every(i=>Number.isFinite(p[i]) && Math.abs(p[i])<1000);
const metres=n=>Math.round(n*1e5)/1e5;
const points={
  'left-hand':'wrist','right-hand':'wrist','left-foot':'ankle','right-foot':'ankle',hips:'hips',body:'hips',
  'left-elbow':'bendGuide','right-elbow':'bendGuide','left-knee':'bendGuide','right-knee':'bendGuide',
  head:'lookAt','left-shoulder':'shoulderGuide','right-shoulder':'shoulderGuide'
};

function target({part,angles,from,position}) {
  if (angles!==undefined) {
    const bounds=angleLimits[part];
    if (!bounds || !angles || typeof angles!=='object' || Array.isArray(angles) || !Object.keys(angles).length) return null;
    const degrees={};
    for (const [key,n] of Object.entries(angles)) {
      if (!Object.hasOwn(bounds,key) || !Number.isFinite(n) || n<bounds[key][0] || n>bounds[key][1]) return null;
      degrees[key]=n;
    }
    // A swivel is the angle around the whole limb axis, not an extra bend of the elbow or knee.
    return bounds.swivelDegrees?{swivelTargetDegrees:degrees.swivelDegrees}:{addedAngles:degrees};
  }
  if (!points[part] || !vector(position) || !vector(from)) return null;
  // The first grab can already include earlier edits. Its displacement is not an offset from the original clip.
  const axes=part==='body'?[0,2]:[0,1,2];
  return {point:points[part],axes:part==='body'?'XZ':'XYZ',
    worldTargetMetres:axes.map(i=>metres(position[i])),dragDeltaMetres:axes.map(i=>metres(position[i]-from[i]))};
}

// The readable lead and the machine-readable record share one set of frame numbers. All spans include both ends.
export function motionDragBrief({frame,frames,fps,active,scope,chosen,rows=[],locale,words}={}) {
  if (!integer(frames,limits.frames) || !integer(frame,frames-1) || !Number.isFinite(fps) || fps<=0 || fps>limits.fps ||
      !parts.includes(active) || !scopes.includes(scope) || !Array.isArray(rows) || rows.length>longestList) return '';
  const list=createList(frames), edits=[];
  for (const row of rows) {
    const {part,frame:at,reach,scope:range='local'}=row || {};
    if (!parts.includes(part) || !scopes.includes(range) || !integer(at,frames-1) || !integer(reach,longestReach) || !reach) return '';
    const goal=target(row);
    if (!goal) return '';
    const edit={part,frame:at,scope:range,spanInclusive:list.span(row),...goal};
    if (range!=='whole') edit.fadeFrames=reach;
    if (range!=='whole' && row.bezier!==undefined) {
      if (!validBezier(row.bezier)) return '';
      edit.bezier={in:[...row.bezier.in],out:[...row.bezier.out]};
    }
    if (part===active && chosen?.part===part && chosen.frame===at) edit.selected=true;
    edits.push(edit);
  }
  const record={source:'selected-original',state:edits.length?'unsaved-preview':'original',frames,fps,frameBase:0,
    currentFrame:frame,selectedPart:active,scope,edits};
  const en=/^en\b/i.test(locale);
  if (edits.some(edit=>edit.bezier)) record.bezierAxes=['timeFraction1','weight1','timeFraction2','weight2'];
  let status=en?(edits.length?'Unsaved preview targets. Verify the result after editing.':'Original motion. No edits yet.'):
    (edits.length?'预览中的修改尚未另存。下列目标需在修改后核对。':'原版动作，尚无修改。');
  if (edits.some(e=>e.worldTargetMetres)) status+=en?' Use world targets in metres. Do not add the drag deltas again.':
    '位置以世界坐标目标为准，单位为米。请勿重复叠加拖动量。';
  const instruction=en?'Confirm the selected source clip first. Save any changes as a new version. Never overwrite the original.':
    '先核对选中的原版动作。请将修改另存为新版，勿覆盖原件。';
  const context=[en?'Frame '+frame:'第 '+frame+' 帧',words?.('part.'+active) || active,words?.('scope.'+scope) || scope].join(' · ');
  return [context,status,instruction,JSON.stringify(record)].join('\n');
}
