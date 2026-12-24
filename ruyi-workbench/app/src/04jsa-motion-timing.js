// Independently check the edit coordinates and the guard on the returned
// master. Suggestions are diagnostics on a different file (the old take).
// They never satisfy a delivery check for an edit.
const RuyiMotionTiming=(()=>{
  const {finite,integer,fields}=RuyiMotionPolicy;
  const exact=(v,keys)=>!!v && typeof v==='object' && !Array.isArray(v) &&
    keys.length===Object.keys(v).length && keys.every(k=>Object.hasOwn(v,k));
  const near=(x,y)=>Number.isFinite(x) && Math.abs(x-y)<=1e-8;
  const metrics=['maxRootStepMetres','maxRootAcceleration','maxHorizontalAcceleration','peakRotationDegrees',
    'maxContactStepMetres','maxContactDriftMetres','maxContactPathMetres','maxPenetrationMetres'];
  // Pinned Hermite endpoints and weighted harmonic interior slopes. Check
  // the quadratic derivative's vertex too. Sampling just the knots can
  // miss a reversal or a rate above 2x between successive output frames.
  function curve(spec,frames=3600) {
    if (!fields(spec,['startFrame','endFrame','keys']) || !integer(frames,5,3600)) return;
    const {startFrame:a,endFrame:end,keys}=spec,b=end-1;
    if (!integer(a,0,frames-5) || !integer(end,a+5,frames) ||
        !Array.isArray(keys) || !integer(keys.length,1,16)) return;
    const x=[a],y=[a],h=[],s=[],bounds=[];
    for (const k of keys) {
      if (!fields(k,['frame','sourceFrame']) || !integer(k.frame,x.at(-1)+1,b-1) ||
          !finite(k.sourceFrame,y.at(-1),b) || k.sourceFrame<=a || k.sourceFrame>=b) return;
      x.push(k.frame);
      y.push(k.sourceFrame);
    }
    x.push(b);
    y.push(b);
    for (let i=1;i<x.length;i++) {
      h.push(x[i]-x[i-1]);
      s.push((y[i]-y[i-1])/h.at(-1));
    }
    const m=[1];
    for (let i=1;i<s.length;i++) {
      const w1=2*h[i]+h[i-1],w2=h[i]+2*h[i-1];
      m.push(s[i-1] && s[i]?(w1+w2)/(w1/s[i-1]+w2/s[i]):0);
    }
    m.push(1);
    bounds.push(...m);
    const q=[];
    for (let i=0;i<s.length;i++) {
      const c=3*s[i]-2*m[i]-m[i+1],d=m[i]+m[i+1]-2*s[i],t=-c/(3*d);
      if (d && t>0 && t<1) bounds.push(m[i]+t*(2*c+t*3*d));
      for (let j=0;j<h[i];j++) {
        const u=j/h[i],v=y[i]+h[i]*u*(m[i]+u*(c+u*d));
        q.push(Math.abs(v-Math.round(v))<1e-10?Math.round(v):v);
      }
    }
    q.push(b);
    const lo=Math.min(...bounds),hi=Math.max(...bounds);
    if (lo< -1e-8 || hi>2+1e-8) return;
    let first=end,last=a,holdFrames=0,maxShiftFrames=0;
    for (const [i,v] of q.entries()) {
      if (v!==a+i) {
        first=Math.min(first,a+i);
        last=a+i;
        maxShiftFrames=Math.max(maxShiftFrames,Math.abs(v-a-i));
      }
      if (v===q[i-1] || v===q[i+1]) holdFrames++;
    }
    if (last<first) return;
    return {startFrame:a,endFrame:end,guardStartFrame:Math.max(0,first-2),guardEndFrame:Math.min(frames,last+3),
      minRate:Math.max(0,lo),maxRate:Math.min(2,hi),holdFrames,maxShiftFrames};
  }
  function sample(v,n) {
    if (!exact(v,[...metrics,'contactStatus','contactPairs','doubleSupportFrames']) ||
        !integer(v.doubleSupportFrames,0,n) || !integer(v.contactPairs,0,n-1) ||
        !['estimated','no_support','sparse','unavailable'].includes(v.contactStatus)) return false;
    return metrics.every(k=>k.startsWith('maxContact') && !v.contactPairs ?
      v[k]===null : finite(v[k],0,k==='peakRotationDegrees'?180.0001:1e8));
  }
  function report(v,spec,frames) {
    const shape=curve(spec,frames);
    if (!shape || !exact(v,['schema','interpolation','status','reason','regressions',...Object.keys(shape),
        'maxRootOffsetMetres','lostSupportFrames','lostSupportRuns','before','trial']) ||
        v.schema!=='ruyi.motion.time-map.v1' || v.interpolation!=='monotone_cubic' ||
        !Object.entries(shape).every(([k,value])=>['minRate','maxRate','maxShiftFrames'].includes(k)?
          near(v[k],value):v[k]===value)) return;
    const n=v.guardEndFrame-v.guardStartFrame;
    if (!finite(v.maxRootOffsetMetres,0,1e6) || !integer(v.lostSupportFrames,0,frames) ||
        !integer(v.lostSupportRuns,0,4*frames) || !sample(v.before,n) || !sample(v.trial,n)) return;
    const issues=metrics.filter(k=>v.before[k]!==null && v.trial[k]!==null && v.trial[k]>v.before[k]+1e-6);
    for (const k of ['lostSupportFrames','lostSupportRuns']) if (v[k]) issues.push(k);
    const missing=[v.before,v.trial].some(m=>m.contactStatus!=='estimated' || !m.contactPairs);
    if (!Array.isArray(v.regressions) || v.regressions.length!==issues.length ||
        !issues.every((s,i)=>v.regressions[i]===s) ||
        (issues.length?v.reason!=='regression':missing?v.reason!=='missing_evidence':
          !['accepted','no_change','missing_evidence'].includes(v.reason)) ||
        v.status!==(v.reason==='accepted'?'applied':'reverted')) return;
    return v;
  }
  // 'source': made from another file than the job says. false: the parts do not fit together.
  function reconcile(row,link,check) {
    const tagged=link.artifacts.filter(a=>a.timeMap!==undefined), from=row.sources?.length===1 && (row.sourceHashes?.[row.sources[0]]||row.sources[0]);
    if (tagged.some(a=>typeof a.sourceSha256==='string' && /^[a-f0-9]{64}$/.test(from) && a.sourceSha256!==from)) return 'source';
    if (!tagged.length && link.settings?.timeMap===undefined) return check('time_map_guard');
    const settings=row.settings, master=row.artifacts.find(a=>a.timeMap);
    if (row.operation!=='motion_compose' || tagged.length!==1 || !master || master.role!=='master' ||
        master.type!=='motion.clip' || master.fps!==30 || ![22,30,77].includes(master.joints) ||
        master.fidelity==='contains_estimated_pose' || !settings?.timeMap || settings.groundMetres===undefined ||
        !fields(settings,['groundMetres','expectedFrames','timeMap','blender','unreal','rootMotion','scene','space','biomechanics']) ||
        settings.expectedFrames!==undefined && settings.expectedFrames!==master.frames ||
        row.artifacts.filter(a=>a.role==='master' && a.type==='motion.clip').length!==1 ||
        row.sources?.length!==1 || row.timeline?.ranges?.length!==1 || !check('outside_unchanged','passed')) return false;
    const src=row.sources[0],range=row.timeline.ranges[0],v=master.timeMap;
    if (!master.sourceSha256 || (row.sourceHashes?.[src]||src)!==master.sourceSha256 ||
        range.source && range.source!==src || range.sourceFps!==30 ||
        range.startFrame!==0 || range.sourceStart!==0 || range.endExclusive!==master.frames ||
        range.sourceEnd!==master.frames) return false;
    if (v.status==='reverted') row.delivery='time_map_reverted';
    return check('time_map_guard',v.status==='applied'?'passed':v.reason==='regression'?'failed':'inconclusive');
  }
  function windowAllowed(auth,phase,max=3600) {
    return fields(auth,['startFrame','endFrame','maxRootOffsetMetres']) &&
      integer(auth.startFrame,0,max-5) && integer(auth.endFrame,auth.startFrame+5,Math.min(max,auth.startFrame+240)) &&
      auth.startFrame<=phase?.startFrame && phase.endFrame<auth.endFrame && finite(auth.maxRootOffsetMetres,0,1) &&
      auth.maxRootOffsetMetres>0;
  }
  const unavailable=['unsupported_source','window_outside_motion','budget_exceeded','already_supported',
    'insufficient_braking','missing_support','insufficient_room','other_conflict','offset_limit','guard_rejected',
    'no_progress','constraints_unmet'];
  const tried=['guard_rejected','offset_limit','no_progress','constraints_unmet'];
  const base=['schema','sourceSha256','phaseIndex','authorization','status','reason','trialCount','rechecked',
    'reviewRequired','advisoryOnly'];
  const change=['timeMap','maxRootOffsetMetres','holdFrames','holdSourceFrame','before','after','trialStatus','phaseIntentStatus'];
  function conflict(c,stop) {
    if (c.status==='inconclusive' || Object.entries(c.checks).some(([k,s])=>
      k!=='phases' && ['failed','inconclusive'].includes(s))) return true;
    return c.phases.some(p=>p!==stop && ['conflict','inconclusive'].includes(p.intent?.status) ||
      ['conflict','inconclusive'].includes(p.gesture?.status) ||
      !['passed','measured'].includes(p.status) && (p!==stop || p.status!=='failed' ||
        p.issueCount!==p.issues.length || p.issues.some(i=>!['endSpeedMax','brakingMinFraction'].includes(i.metric))));
  }
  function suggestion(v,audit,same) {
    const c=audit.candidates[0],stops=c?.phases?.filter(p=>p.intent?.activity==='stop');
    const phase=stops?.[0],auth=v?.authorization;
    if (audit.count!==1 || c.fps!==30 || stops?.length!==1 || !windowAllowed(auth,phase) ||
        v?.schema!=='ruyi.motion.time-map-suggestion.v1' || v.sourceSha256!==c.sha256 ||
        v.phaseIndex!==phase.index || v.reviewRequired!==true || v.advisoryOnly!==true ||
        !integer(v.trialCount,0,6)) return;
    if (v.status==='unavailable') {
      if (!exact(v,base) || !unavailable.includes(v.reason) || v.rechecked!==(v.reason==='constraints_unmet') ||
          !!v.trialCount!==tried.includes(v.reason)) return;
      return v;
    }
    const cue=phase.intent,signals=cue.signals,after=v.after,overlap=v.timeMap;
    const old={status:cue.status,score:cue.score,endSpeedMetresPerSecond:signals.endSpeedMetresPerSecond,
      brakingFraction:signals.brakingFraction};
    const gesture=c.phaseGestureStatus!==undefined, statuses=['weak','supported'];
    if (!exact(v,[...base,...change,...(gesture?['phaseGestureStatus']:[])]) ||
        v.status!=='proposed' || v.reason!=='improved_stop' || v.rechecked!==true || !v.trialCount ||
        c.frames>600 || ![22,30,77].includes(c.joints) || conflict(c,phase) || phase.endFrame-phase.startFrame<30 ||
        !['conflict','weak'].includes(cue.status) || !(signals.startSpeedMetresPerSecond>=.6) ||
        !(old.brakingFraction>=.5) || !(old.endSpeedMetresPerSecond>=.3) ||
        !same(v.before,old) || !exact(after,Object.keys(old)) || after.status!=='supported' ||
        !finite(after.score,Math.max(70,old.score+10),100) ||
        !finite(after.endSpeedMetresPerSecond,0,old.endSpeedMetresPerSecond*.8) ||
        !finite(after.brakingFraction,old.brakingFraction,1) ||
        v.trialStatus!==(c.status==='measured'?'measured':'passed') ||
        !statuses.includes(v.phaseIntentStatus) || gesture && !statuses.includes(v.phaseGestureStatus) ||
        !finite(v.maxRootOffsetMetres,0,auth.maxRootOffsetMetres) ||
        !finite(v.holdSourceFrame,phase.endFrame-8,phase.endFrame+4) || v.holdSourceFrame%1!==.5 ||
        overlap?.startFrame!==auth.startFrame || overlap.endFrame!==auth.endFrame ||
        v.holdFrames!==6 || curve(overlap,c.frames)?.holdFrames!==v.holdFrames ||
        ![phase.endFrame-4,phase.endFrame+1].every(frame=>overlap.keys.some(k=>
          k.frame===frame && k.sourceFrame===v.holdSourceFrame))) return;
    return v;
  }
  return Object.freeze({curve,report,reconcile,windowAllowed,suggestion});
})();
