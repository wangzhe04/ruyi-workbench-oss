import { el } from './util.js';
import { actorLabels } from './chat-render-primitives.js';
import { revisionEvidence } from './hyperlink-timing.js';
import { catalogFilters } from './hyperlink-catalog.js';
import { bodyDetails, spaceDetails, shortDetails } from './hyperlink-body.js';
import { text, note, heading, button, badge, group, label, numberField } from './hyperlink-controls.js';
import { metricList, soleDetails } from './hyperlink-evidence.js';
import { checkedAnalysis, issueRange, supportPhases, libraryFilter, candidateMetrics, playbackVerified,
  sceneEvidence, rigEvidence, footLockEvidence, cycleEvidence } from './hyperlink-model.js';
import { count, positive, rows, digest } from './hyperlink-core.js';

export function mountSearch(host,filters,apply,run) {
  const form=el('form','hl-search hl-tools');
  form.setAttribute('role','search');
  form.setAttribute('aria-label',text('searchLibrary'));
  const size=el('span','hl-sub');
  size.setAttribute('role','status');
  const advanced=el('div','hl-tools hl-advanced');
  if (run) {
    form.append(button(text('allClips'),()=>apply({})),badge(text('jobClips',{run:run.slice(0,8)})),size);
  } else {
    const search=el('input');
    search.type='search';
    search.maxLength=128;
    search.value=filters.query || '';
    search.placeholder=text('searchLibrary');
    search.title=text('searchHint');
    search.setAttribute('aria-description',search.title);
    search.setAttribute('aria-label',text('searchLibrary'));
    const submit=button(text('search'));
    submit.type='submit';
    const extra=Object.keys(filters).filter(k=>k!=='query').length;
    const expand=button(text('filter')+(extra ? ' · '+extra : ''),()=>{
      advanced.hidden=!advanced.hidden;
      expand.setAttribute('aria-expanded',String(!advanced.hidden));
    });
    advanced.hidden=true;
    advanced.id='hl-filter-fields';
    expand.setAttribute('aria-expanded','false');
    expand.setAttribute('aria-controls',advanced.id);
    const skeleton=el('input');
    skeleton.maxLength=48;
    skeleton.type='text';
    skeleton.value=filters.skeleton || '';
    skeleton.placeholder='somaskel77';
    const min=numberField('framesMin',filters.framesMin ?? '',1,1e6);
    const max=numberField('framesMax',filters.framesMax ?? '',1,1e6);
    function support(name) {
      const picker=el('select');
      picker.add(new Option(text('all'), ''));
      for (const phase of supportPhases) picker.add(new Option(text('phase.'+phase),phase));
      picker.value=filters[name] || '';
      return label(name,picker);
    }
    const start=support('startSupport'), end=support('endSupport');
    const warning=note('');
    warning.hidden=true;
    warning.setAttribute('role','alert');
    advanced.append(label('skeleton',skeleton),label('framesMin',min),label('framesMax',max),start,end);
    const annotation=catalogFilters(advanced,filters);
    advanced.append(warning);
    form.append(search,submit,expand);
    if (extra || filters.query) { const clear=button(text(extra?'clear':'clearSearch'),()=>apply({})); clear.dataset.clear=''; form.append(clear); }
    form.append(size,advanced);
    form.onsubmit=e=>{
      e.preventDefault();
      const next=libraryFilter({query:search.value,framesMin:min.value,framesMax:max.value,skeleton:skeleton.value,
        startSupport:start.lastChild.value,endSupport:end.lastChild.value,...annotation()});
      if (!next) {
        warning.textContent=text('badFilter');
        warning.hidden=false;
        if (advanced.hidden) expand.click();
        return;
      }
      apply(next);
    };
  }
  host.append(form);
  return total=>{ size.textContent=text('resultCount',{n:total}); };
}

const number = (value,digits=2) => Number(value.toFixed(digits)).toString();
const measured = value => Number.isFinite(value) && value>=0;
const metricName = new Set(['maxContactDriftMetres','maxPenetrationMetres','maxContactStepMetres','maxRootStepMetres',
  'peakRotationDegrees','maxContactPathMetres','maxRootAcceleration','peakAngularSpeedDegrees','targetErrorMetres']);
const limbs = new Set(['left-hand','right-hand','left-foot','right-foot']);
function trajectory(profile) {
  const line=el('div','hl-tools');
  if (supportPhases.includes(profile?.startSupport) && supportPhases.includes(profile?.endSupport)) {
    line.append(badge(text('support',{start:text('phase.'+profile.startSupport),end:text('phase.'+profile.endSupport)})));
  }
  if (measured(profile?.horizontalPathMetres)) line.append(badge(text('path',{n:number(profile.horizontalPathMetres)})));
  if (measured(profile?.averageSpeedMetresPerSecond)) line.append(badge(text('speed',{n:number(profile.averageSpeedMetresPerSecond)})));
  if (Number.isFinite(profile?.turnDegrees)) line.append(badge(text('turn',{n:number(profile.turnDegrees,1)})));
  return line.childElementCount ? line : null;
}

function targetRows(host,targets,from,to,select) {
  const list=el('ul','hl-jobs');
  for (const row of rows(targets,32)) {
    if (!count(row?.frame) || row.frame<from || row.frame>=to || !limbs.has(row.joint) ||
        !measured(row.errorMetres) || !measured(row.toleranceMetres)) continue;
    const item=el('li','hl-line');
    const passed=row.passed===true && row.errorMetres<=row.toleranceMetres;
    item.append(button(text('targetFrame',{frame:row.frame,joint:text('joint.'+row.joint)}),()=>select(row.frame,row.frame+1)),
      badge(text('targetError',{error:number(row.errorMetres*1000,1),limit:number(row.toleranceMetres*1000,1)}),passed ? '' : 'warn'));
    if (row.reachClamped===true) item.append(badge(text('clamped'),'warn'));
    list.append(item);
  }
  if (list.childElementCount) host.append(heading(text('targets')),list);
  if (targets?.length>32) host.append(note(text('partialList')));
}

function loopEvidence(host,cycle) {
  const after=cycle?.after || cycle;
  if (!after || !['travel','inPlace'].includes(after.mode)) return;
  const {wrap,panel}=group('loopEvidence');
  const fields=[
    ['rootGapMetres',1000,'mm'],['rotationGapDegrees',1,'°'],['footGapMetres',1000,'mm'],
    ['rootVelocityGapMetresPerSecond',1,'m/s'],['angularVelocityGapDegreesPerSecond',1,'°/s'],['contactMismatchChannels',1,'']
  ];
  const table=el('table','hl-compare');
  const labels=table.createTHead().insertRow();
  const before=cycle.before;
  labels.append(el('th','',text('root.'+after.mode)));
  if (before) labels.append(el('th','',text('before')));
  labels.append(el('th','',text(before ? 'after' : 'measured')));
  const body=table.createTBody();
  for (const [key,factor,unit] of fields) {
    if (!measured(before?.[key]) && !measured(after[key])) continue;
    const row=body.insertRow();
    row.append(el('th','',text(key)));
    for (const source of (before ? [before,after] : [after])) row.append(el('td','',measured(source[key])
      ? number(source[key]*factor,2)+(unit?' '+unit:'') : '—'));
  }
  if (cycle.terminalClosureKey===true && positive(cycle.periodFrames)) panel.append(note(text('period',{n:cycle.periodFrames})));
  if (body.rows.length) panel.append(table);
  if (cycle.search?.supportMismatch===true) panel.append(note(text('cycleSupport')));
  if (panel.childElementCount) host.append(wrap);
}

const millimetres=v=>v>0 && v<.0001?'<0.1 mm':number(v*1000,1)+' mm';
function sceneDetails(host,scene,lo,hi,select) {
  if (!scene) return;
  const {wrap,panel}=group('scene');
  host.append(wrap);
  const parts=sceneEvidence(scene,lo,hi);
  if (!parts) {
    wrap.firstChild.append(' · ',badge(text('analysis.inconclusive'),'warn'));
    panel.append(note(text('noSignal')));
    return;
  }
  const state=s=>badge(text('analysis.'+s),s==='passed'?'':'warn');
  wrap.firstChild.append(' · ',state(scene.status));
  panel.append(note(text('sceneScope')));
  const list=el('ol','hl-jobs');
  for (const {row:r,peaks} of parts) {
    const line=el('li','hl-line');
    const group=el('div','hl-stack');
    const label=el('div','hl-tools');
    label.append(el('strong','',r.index+' · '+text('joint.'+r.joint)+' · '+text('scene.'+r.mode)),
      state(r.status),note(text('coverage',{start:r.startFrame,end:r.endFrame-1})));
    const info=el('div','hl-tools');
    info.append(note(text('sceneTolerance',{value:millimetres(r.toleranceMetres)})));
    if (count(r.violatedFrames)) info.append(badge(text('violatedFrames',{n:r.violatedFrames}),r.violatedFrames?'warn':''));
    if (r.violatedIntervals) info.append(badge(text('space.violatedIntervals',{n:r.violatedIntervals}),'warn'));
    if (r.missingFrames) info.append(badge(text('missingSamples',{n:r.missingFrames}),'warn'));
    group.append(label,info);
    const links=el('div','hl-tools');
    for (const p of peaks) {
      const location=p.fraction?text('spaceInterpolation',{start:p.frame,end:p.frame+1,n:number(p.fraction*100,3)}):
        count(p.frame)?text('frame',{frame:p.frame}):'';
      const caption=text('scene.'+p.key)+' '+millimetres(p.value)+(location?' · '+location:'');
      if (count(p.frame) && select) {
        const jump=button(caption,()=>select(p.frame,p.frame+(p.fraction?2:1)));
        jump.dataset.peak=p.key;
        links.append(jump);
      } else links.append(note(caption));
    }
    if (links.childElementCount) group.append(links);
    line.append(group);
    list.append(line);
  }
  panel.append(list);
  const fix=scene.repair;
  if (!fix?.requested || !['applied','unchanged','rejected'].includes(fix.status) ||
      !count(fix.affectedFrames) || !measured(fix.maxCorrectionMetres)) return;
  panel.append(heading(text('sceneRepair')+' · '+text('repair.'+fix.status)),
    note(text('sceneCorrection',{n:fix.affectedFrames,value:millimetres(fix.maxCorrectionMetres)})));
  const table=el('table','hl-compare');
  const cols=table.createTHead().insertRow();
  for (const key of ['comparison','before','after']) cols.append(el('th','',text(key)));
  const body=table.createTBody();
  for (const key of ['failedCount','unknownCount','maxContactErrorMetres','maxPenetrationMetres','maxHoverMetres']) {
    const values=[fix.before?.[key],fix.after?.[key]];
    if (!values.some(measured)) continue;
    const row=body.insertRow();
    row.append(el('th','',text('scene.'+key)));
    for (const v of values) row.append(el('td','',!measured(v)?'—':key.endsWith('Metres')?millimetres(v):String(v)));
  }
  if (body.rows.length) panel.append(table);
}

function analysisDetails(host,checked,select) {
  const {report,full}=checked;
  const {wrap,panel}=group('analysis');
  const warn=['inconclusive','failed'].includes(report.status);
  wrap.firstChild.append(' · ',badge(text('analysis.'+report.status),warn ? 'warn' : ''));
  panel.append(note(text('analysisScope',{start:report.sourceStart,end:report.sourceEnd-1})));
  const trajectoryLine=trajectory(report.profile);
  if (!full && trajectoryLine) panel.append(trajectoryLine);
  const issues=el('div','hl-tools');
  for (const issue of rows(report.issues,40)) {
    if (!metricName.has(issue?.metric)) continue;
    const range=issueRange(issue,report);
    const name=text(issue.metric);
    if (range) issues.append(button(name+' · '+text('coverage',{start:range.start,end:range.end-1}),()=>select(range.start,range.end)));
    else issues.append(badge(name+' · '+text(measured(issue.value) ? 'exceeds' : 'noSignal'),'warn'));
  }
  if (issues.childElementCount) panel.append(issues);
  if (report.issues?.length>40) panel.append(note(text('partialList')));
  bodyDetails(panel,report.biomechanics,report.sourceStart,report.sourceEnd,select);
  spaceDetails(panel,report.space,report.sourceStart,report.sourceEnd,select);
  if (report.metrics) panel.append(metricList({metrics:report.metrics,quality:{limits:report.limits}}));
  soleDetails(panel,report.metrics?.footClearance,frame=>select(frame,frame+1));
  targetRows(panel,report.targets,report.sourceStart,report.sourceEnd,select);
  sceneDetails(panel,report.scene,report.sourceStart,report.sourceEnd,select);
  loopEvidence(panel,report.loop);
  host.append(wrap);
}

export function motionDetails(host,item,intervals) {
  const checked=checkedAnalysis(item);
  const profile=trajectory(item.profile) || (checked?.full && trajectory(checked.report.profile));
  if (profile) host.append(profile);
  const select=(start,end)=>intervals.select(start,end);
  bodyDetails(host,item.biomechanics,0,item.frames,select,item);
  spaceDetails(host,item.space,0,item.frames,select);
  shortDetails(host,item);
  sceneDetails(host,item.scene,0,item.frames,select);
  if (checked) analysisDetails(host,checked,select);
  loopEvidence(host,item.loop);
  repairEvidence(host,item.repair);
  revisionEvidence(host,item,select);
  targetRows(host,item.targets,0,item.frames,select);
  jobTiming(host,item.timing);
}

const clockValue = value=>value>=1000 ? number(value/1000,2)+' s' : number(value,1)+' ms';
export function jobTiming(host,timing) {
  if (!measured(timing?.totalMs) || !['cpu','worker','serial'].includes(timing.lane)) return;
  const {wrap,panel}=group('timing');
  wrap.firstChild.append(' · '+text('lane.'+timing.lane)+' · '+clockValue(timing.totalMs));
  const list=el('dl','hl-metrics');
  for (const key of ['firstPreviewMs','startupMs','workerQueueMs','gpuQueueMs','modelLoadMs','inferenceMs','analysisMs',
    'validationMs','exportMs','editorMs','previewMs']) {
    if (!measured(timing[key]) || key==='firstPreviewMs' && timing[key]>timing.totalMs) continue;
    const part=el('div');
    part.append(el('dt','',text('timing.'+key)),el('dd','',clockValue(timing[key])));
    list.append(part);
  }
  if (list.childElementCount) panel.append(list);
  for (const [i,round] of rows(timing.rounds,4).entries()) {
    if (count(round?.seed) && positive(round.samples) && measured(round.inferenceMs)) panel.append(
      note(text('roundTime',{n:i+1,seed:round.seed,count:round.samples,time:clockValue(round.inferenceMs)})));
  }
  panel.append(note(text('timingScope')));
  host.append(wrap);
}

function repairEvidence(host,repair) {
  if (!['applied','unchanged'].includes(repair?.status) || repair.fixedSupport!==true || repair.evaluationSpace!=='travel') return;
  const {wrap,panel}=group('repairEvidence');
  wrap.firstChild.append(' · '+text('repair.'+repair.status));
  const stages=el('div','hl-tools');
  for (const stage of rows(repair.stages,3)) {
    if (!['root_spike','ground_lift','foot_lock'].includes(stage?.stage) ||
        !['accepted','rejected','skipped'].includes(stage.status)) continue;
    const reason=stage.reason;
    const parts=[text('repair.'+stage.stage),text('repair.'+stage.status)];
    if (reason==='missing_evidence') parts.push(text('noSignal'));
    if (reason==='no_measured_improvement') parts.push(text('noImprovement'));
    if (typeof reason==='string' && reason.startsWith('regressed_')) {
      const key=reason.slice(10);
      parts.push(metricName.has(key)?text(key):text('regressed'));
    }
    stages.append(badge(parts.join(' · '),stage.status==='rejected'?'warn':''));
  }
  panel.append(note(text('repairScope')),stages);
  const table=el('table','hl-compare');
  const cols=table.createTHead().insertRow();
  for (const key of ['comparison','before','after','delivered']) cols.append(el('th','',text(key)));
  const values=['before','after','delivered'].map(key=>candidateMetrics({metrics:repair[key]}));
  const body=table.createTBody();
  for (const key of new Set(values.flatMap(list=>list.map(m=>m.key)))) {
    const line=body.insertRow();
    line.append(el('th','',text(key)));
    for (const list of values) {
      const m=list.find(v=>v.key===key);
      line.append(el('td','',m ? m.value+(m.unit?' '+m.unit:'') : '—'));
    }
  }
  if (body.rows.length) panel.append(table);
  host.append(wrap);
}

export function reportSummary(host,report) {
  const checked=checkedAnalysis({analysis:report,frames:report?.sourceEnd,fps:report?.fps});
  if (!checked) { host.append(note(text('noMetrics')));return; }
  const title=el('div','hl-head');
  title.append(heading(text('analysis')),badge(text('analysis.'+report.status),['failed','inconclusive'].includes(report.status)?'warn':''));
  host.append(title,note(text('analysisScope',{start:report.sourceStart,end:report.sourceEnd-1})));
  const profile=trajectory(report.profile);
  if (profile) host.append(profile);
  host.append(metricList({metrics:report.metrics,quality:{limits:report.limits}}));
  bodyDetails(host,report.biomechanics,report.sourceStart,report.sourceEnd);
  spaceDetails(host,report.space,report.sourceStart,report.sourceEnd);
  for (const issue of rows(report.issues,40)) {
    if (!metricName.has(issue?.metric)) continue;
    const span=issueRange(issue,report);
    host.append(note(text(issue.metric)+' · '+(span?text('coverage',{start:span.start,end:span.end-1}):
      text(measured(issue.value)?'exceeds':'noSignal'))));
  }
  loopEvidence(host,report.loop);
  sceneDetails(host,report.scene,report.sourceStart,report.sourceEnd);
}

export function playbackDetails(host,receipt) {
  const panel=el('section','hl-media');
  host.append(panel);
  if (!playbackVerified(receipt)) {
    panel.append(heading(text('editorUnverified')),note(text('playbackPending')));
    return;
  }
  const p=receipt.editor;
  panel.append(heading(text('playbackVerified')),note(text('playbackCoverage',{n:p.framesChecked,transitions:p.transitions,
    blend:p.blendFrames,meshes:p.skinnedMeshes})),note(p.names.join(' → ')),metricList({metrics:p}),note(text('playbackLimit')));
  const {wrap,panel:inner}=group('transitionEvidence');
  const list=el('ul','hl-jobs');
  for (const s of p.seams) {
    const line=el('li','hl-stack');
    line.append(note(s.name+' · '+text('coverage',{start:s.startFrame,end:s.endFrame})),metricList({metrics:s}));
    list.append(line);
  }
  inner.append(list);
  panel.append(wrap);
}

const rigDistance=v=>v>0 && v<.000001?'<0.001 mm':number(v*1000,v<.0001?3:2)+' mm';

function footLockSummary(panel,rig,comparison) {
  if (!rig.footLock) return;
  const lock=footLockEvidence(rig,comparison);
  if (!lock) { panel.append(note(text('rigLockMissing'))); return; }
  const pair=el('div','hl-tools');
  const applied=lock.status==='applied';
  pair.append(badge(text('rigLockState.'+lock.status),applied?'':'warn'));
  if (applied) {
    pair.append(el('strong','',text('rigLockDrift',{before:rigDistance(lock.beforeDriftMetres),after:rigDistance(lock.afterDriftMetres)})));
    panel.append(pair,note(text('rigLockDetails',{n:lock.adjustedFrames,runs:lock.adjustedRuns,
      distance:rigDistance(lock.maxCorrectionMetres),angle:number(lock.maxRotationDegrees,3)})));
  } else {
    pair.append(note(text('rigLockReason.'+lock.reason)));
    panel.append(pair);
  }
}

function cycleSummary(panel,rig,c) {
  if (!rig.cycleClosure) return;
  const cycle=cycleEvidence(rig,c);
  if (!cycle) { panel.append(note(text('rigCycleMissing'))); return; }
  const {wrap,panel:details}=group('rigCycle');
  wrap.firstChild.append(' · ',badge(text('rigCycleState.'+cycle.status),cycle.status==='rejected'?'warn':''));
  const precise=v=>v>0 && v<.000001?'<0.000001':number(v,6);
  if (cycle.status==='applied') {
    details.append(note(text('rigCycleCorrection',{n:cycle.adjustedTracks,angle:precise(cycle.maxCorrectionDegrees)})));
  } else details.append(note(text('rigCycleReason.'+cycle.reason)));
  if (cycle.periodFrames!==null) {
    details.append(note(text('rigCycleVelocity',{before:precise(cycle.beforeAngularVelocityGapDegreesPerSecond),
      after:precise(cycle.afterAngularVelocityGapDegreesPerSecond)})),
      note(text('rigCycleReadback',{n:cycle.periodFrames,gap:precise(cycle.nativeBoundaryErrorDegrees)})),
      note(text('rigCycleScope')));
  }
  panel.append(wrap);
}

function rigComparison(host,evidence,rig,openClip) {
  const {comparison:c,source}=evidence;
  const {wrap,panel}=group('rigComparison');
  wrap.open=true;
  wrap.firstChild.append(' · ',text('rigCoverage',{n:c.framesChecked}));
  footLockSummary(panel,rig,c);
  const support=el('div','hl-tools');
  support.append(badge(text('rigSupport',{n:c.supportFrames})),badge(text('rigRuns',{n:c.supportRuns})));
  if (c.driftWindow) support.append(el('strong','',text('rigDrift',{source:rigDistance(c.scaledSourceDriftMetres),
    target:rigDistance(c.targetDriftMetres)})));
  else support.append(note(text(!c.supportFrames?'rigNoSupport':rig.rootMotion==='inPlace'?'rigNoTravel':'rigNoRuns')));
  panel.append(support);
  const metrics=el('dl','hl-metrics');
  const row=(name,metres)=>{
    const line=el('div');
    line.append(el('dt','',text('rigMetric.'+name)),el('dd','',rigDistance(metres)));
    metrics.append(line);
  };
  row('wrist',c.wristOffsetP95Metres);
  row('ankle',c.ankleOffsetP95Metres);
  if (c.supportFrames) row('height',c.supportHeightP95Metres);
  row('native',c.nativePositionMaxMetres);
  panel.append(metrics,note(text('rigScope')));
  const peak=group('rigPeaks');
  const jump=(key,caption,start,end=start+1)=>{
    const title=caption+' · '+(end===start+1?text('frame',{frame:start}):text('coverage',{start,end:end-1}));
    if (!source) { peak.panel.append(note(title)); return; }
    const action=button(title,()=>openClip(source.ref,source.sha256,{...source,start,end}));
    action.dataset.rigPeak=key;
    peak.panel.append(action);
  };
  peak.panel.append(note(text(source?'rigOpenSource':'rigUnbound')));
  if (c.driftWindow) {
    jump('drift',text('rigDriftPeak')+' · '+text('joint.'+c.driftPeakJoint)+' · '+rigDistance(c.targetDriftMetres),c.driftPeakFrame);
    jump('window',text('rigWindow'),...c.driftWindow);
  }
  if (c.supportFrames) jump('height',text('rigHeightPeak')+' · '+text('joint.'+c.supportPeakJoint)+' · '+
    rigDistance(c.supportHeightMaxMetres),c.supportPeakFrame);
  for (const kind of ['wrist','ankle']) {
    const joint=c[kind+'PeakSide']+'-'+kind;
    jump(kind,text('joint.'+joint)+' · '+rigDistance(c[kind+'OffsetMaxMetres']),c[kind+'PeakFrame']);
  }
  jump('native',text('rigMetric.native')+' · '+rigDistance(c.nativePositionMaxMetres),c.nativePeakFrame);
  peak.panel.append(note(text('rigPeakScope')));
  panel.append(peak.wrap);
  cycleSummary(panel,rig,c);
  host.append(wrap);
}

export function editorDetails(host,editor,openClip) {
  const actor=actorLabels(editor,text);
  if (actor.length) host.append(...actor.map(line=>badge(line)),...(editor.placement?[note(text('actorPositionHint'))]:[]));
  const rig=editor?.targetRig;
  if (!digest(rig?.profile) || !count(rig.mapped) || !count(rig.skinnedMeshes) || !(rig.scale>0) ||
      !Number.isFinite(rig.scale) || !['travel','inPlace'].includes(rig.rootMotion) || !measured(rig.maxPositionErrorMetres) ||
      !measured(rig.maxRotationErrorDegrees)) return;
  const evidence=rigEvidence(editor);
  if (evidence) rigComparison(host,evidence,rig,openClip);
  else if (rig.comparison) host.append(note(text('rigMissing')));
  const {wrap,panel}=group('rig');
  panel.append(note(text('rigInfo',{mapped:rig.mapped,n:rig.skinnedMeshes,scale:number(rig.scale,5),mode:text('root.'+rig.rootMotion)})),
    note(text('rigError',{position:number(rig.maxPositionErrorMetres*1000,2),rotation:number(rig.maxRotationErrorDegrees,2)})),
    note('SHA-256  '+rig.profile));
  if (count(rig.supportFrames)) {
    const support=el('div','hl-tools');
    if (!evidence) support.append(badge(text('rigSupport',{n:rig.supportFrames})));
    if (Number.isFinite(rig.heightOffsetMetres)) support.append(badge(text('heightOffset',{value:number(rig.heightOffsetMetres*1000,2)})));
    if (!evidence && rig.supportFrames && measured(rig.supportHeightP95Metres)) support.append(badge(text('heightP95',{value:number(rig.supportHeightP95Metres*1000,2)})));
    if (support.childElementCount) panel.append(support);
  }
  host.append(wrap);
}
