// On-demand, bounded evidence for the agent. Selection, budgets and the
// underlying full-precision observations are never changed by this view.
const RuyiMotionCoach=(()=>{
  const policy=RuyiMotionPolicy;
  const take=(obj,keys)=>Object.fromEntries(keys.filter(k=>obj && Object.hasOwn(obj,k)).map(k=>[k,obj[k]]));
  const primary=['leftKneeFlexion','rightKneeFlexion','leftElbowFlexion','rightElbowFlexion',
    'shoulderPelvisYaw','upperSpineTwist','trunkLean','pelvisTilt'];
  const format={
    axes:'World Y up. Frames start at zero and windows exclude the end. Distances use metres.',
    feet:'On somaskel77 use groundMetres and criteria.maxSixPointPenetrationMetres to check both ankles, toe bases and tips. Test the skinned shoes and interpolated frames on the target rig too.',
    angles:'Degrees. Straight flexion is 0. Yaw compares the pelvis and shoulders. Twist uses the rig neutral bone axis. Signed values wrap at ±180.',
    meaning:'Measured values are clip-specific. A reference percentile is a preference, never a clinical or universal anatomical bound. Missing data is not a zero.'
  };
  const pins='Use criteria.pinTargets to reuse an approved 30 fps somaskel77 master and check each pinned pose plus the splice direction and speed. Reuse approved poses; the pin source must be a delivered master bound in expectedSources.';
  const guide={
    preflight:'Check activity, duration, actor profile, root travel, start/end speed, support, contact windows, prop dimensions and clearance before sampling. Ask for missing required geometry.',
    rules:'biomechanics.limits accepts up to 24 records {metric,kind:hard|soft,minDegrees?,maxDegrees?,maxSpeedDegreesPerSecond?,maxChangeDegreesPerFrame?,weight?}. Weight is soft-only. Do not infer hard limits from style.',
    evidence:'Use inspect with query "motion" for short evidence, or "motion:upperSpineTwist,leftKneeFlexion" for up to 8 measured channels. Omit query for the full receipt. Verify source hashes again before delivery.',
    video:'For a video reference inspect facingEvidence. Check shoulders and hips through occlusions and turns. If ambiguous, confirm the initial view. Do not infer true depth or use a proxy as a game-ready master.',
    jointMetrics:policy.angles,
    ...format,pins
  };
  function requested(query) {
    if (query==='motion') return primary;
    const metrics=query.slice(7).split(',').map(s=>s.trim());
    if (query.length>128 || metrics.length>8 || new Set(metrics).size!==metrics.length || !metrics.every(m=>policy.angles.includes(m))) return;
    return metrics;
  }
  function sample(angles,metrics,keys) {
    return Object.fromEntries(metrics.map(k=>{
      const record=angles?.find(a=>a.metric===k);
      return [k,record?take(record,keys):null];
    }));
  }
  function facts(m) {
    return take(m,['steps','stepFrames','stepSupportStatus','maxContactDriftMetres','maxPenetrationMetres','maxRootAcceleration','peakAngularSpeedDegrees',
      'averageSpeedMetresPerSecond','turnDegrees','trajectoryErrorMetres','trajectoryPeakFrame','trajectoryMeasuredFrames',
      'forwardFraction','sceneMaxContactErrorMetres','spaceMaxPenetrationMetres','gripErrorMetres','gripPeakFrame','gripPeakFraction','carriedBoxPenetrationMetres',
      'carriedBoxPeakFrame','carriedBoxPeakFraction','footClearance','pinTargets']);
  }
  function describe(r,query,problem) {
    const metrics=requested(query);
    if (!metrics) return problem('range','Use motion or motion: followed by up to eight distinct joint metrics.');
    const common={...take(r,['schema','profile','run','jobId','state','operation','digest']),
      // The summary replaces the checks, so it must still say what they found.
      ...(RuyiMotionEvidence.missed(r).length?{missed:RuyiMotionEvidence.missed(r)}:{}),
      ...(RuyiMotionEvidence.unfamiliar(r).length?{failedChecks:RuyiMotionEvidence.unfamiliar(r)}:{}),
      summaryOnly:true,reviewRequired:true};
    if (r.facingEvidence) {
      const f=r.facingEvidence;
      const action=f.status==='side_view'?'Use an unobstructed three-quarter view.':
        f.status==='ambiguous'||f.status==='unavailable'?'Confirm initial facing before choosing front or back.':
        f.projectionCrossings?'Check left and right through each turn.':'Check the projected motion against the source.';
      return {...common,facingEvidence:f,proxy:true,note:action+' Monocular depth and limb identity require visual review.'};
    }
    if (r.analysis) {
      const a=r.analysis, b=a.biomechanics;
      const view={...take(a,['skeleton','sourceStart','sourceEnd','fps','status','numericStatus']),
        metrics:facts(a.metrics),issueCount:a.issues?.length||0,issues:(a.issues||[]).slice(0,3)};
      if (b) {
        view.biomechanics={...take(b,['activity','style','score','status','eligible','hardFailures','unknownCount','softWarnings','highlights']),
          support:take(b.support,['status','leftFraction','rightFraction','doubleFraction','airFraction','transitions']),
          angles:sample(b.angles,metrics,['measuredFrames','minDegrees','minFrame','maxDegrees','maxFrame',
            'peakSpeedDegreesPerSecond','speedPeakFrame'])};
      }
      return {...common,analysis:view,...(b?{units:format}:{})};
    }
    if (r.audition) {
      const a=r.audition;
      const view={...take(a,['status','count','eligibleCount','recommendedIndex','intent','briefId','pinTargets']),
        omittedCount:Math.max(0,a.count-3),shortlist:a.candidates.slice(0,3).map(c=>({
          ...take(c,['index','ref','sha256','status','score','selectionScore','eligible','issueCount']),
          issues:c.issues.slice(0,2),metrics:facts(c.metrics),
          ...(c.phases?{phases:RuyiMotionPhases.report(c)}:{}),
          ...(c.intent?{intent:take(c.intent,['activity','status','score','reasons'])}:{}),
          ...(c.reference?{reference:take(c.reference,['status','score','reason'])}:{})
        }))};
      if (a.timeMapSuggestion) view.timeMapSuggestion={...a.timeMapSuggestion,
        ...(a.candidates[0]?.ref?{sourceRef:a.candidates[0].ref}:{})};
      if (a.reference) {
        view.reference={...take(a.reference,['status','reason','ref','sourceSha256','weight','advisoryOnly','skeleton','frames','fps']),
          angles:sample(a.reference.angles,metrics,['p05Degrees','p50Degrees','p95Degrees','spanDegrees'])};
      }
      return {...common,audition:view,
        ...(a.reference||a.pinTargets?{units:a.pinTargets?{...format,pins}:format}:{})};
    }
    if (r.editor?.targetRig || r.editor?.placement || r.editor?.characterScale) {
      const editor=take(r.editor,['engine','frames','fps','source','reloaded','placement','characterScale','targetRig']);
      const note=[
        r.editor.placement && 'Put the actor at placement (metres, Y up, same origin as the objects). This asset starts at the actor.',
        r.editor.placement?.yawDegrees && 'Turn the actor by yawDegrees about Y.',
        Math.abs((r.editor.characterScale??1)-1)>=.03 && 'The character is characterScale times the reference. Motion that touches objects needs that value in motion_keyframe.',
        r.editor.targetRig && 'Check plotted drift on the actual target rig. Native reload error measures serialization accuracy, not foot contact.'
      ].filter(Boolean).join(' ');
      return {...common,editor,...(note?{note}:{})};
    }
    if (r.artifacts?.some(a=>a.type==='motion.clip')) {
      const masters=r.artifacts.filter(a=>a.type==='motion.clip' && a.role==='master');
      const reverted=masters.some(m=>m.timeMap?.status==='reverted');
      return {...common,count:masters.length,masters:masters.map(m=>({...take(m,['ref','sha256','candidate','frames','fps','skeleton','fidelity']),
        ...(m.timeMap?{sourceSha256:m.sourceSha256,timeMap:take(m.timeMap,['status','reason','regressions',
          'startFrame','endFrame','holdFrames','maxRootOffsetMetres','lostSupportFrames','lostSupportRuns'])}:{}),
        metrics:facts(m.metrics),biomechanics:take(m.biomechanics,['status','eligible','score','hardFailures','softWarnings'])})),
        ...(r.replaceRange?{patch:take(r.replaceRange,['startFrame','endFrame','bodyPart','strength','blendFrames',
          'generatedFrames','preservedFrames'])}:{}),
        next:reverted?'This trial was rolled back. Keep the original. Inspect its guard before revising.':
          'Use a brief with refs to audition these exact sources before selection.'};
    }
    return problem('unavailable','No motion observation for this receipt. Inspect without a query for the original delivery.');
  }
  return Object.freeze({guide,describe});
})();
