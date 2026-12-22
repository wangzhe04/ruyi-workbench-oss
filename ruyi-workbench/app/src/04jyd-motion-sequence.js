// One take, not a set of independent library clips. Frame ranges always
// use the original take's time base. No cross-fades are subtracted.
const RuyiMotionSequence=(()=>{
  const policy=RuyiMotionPolicy, base=RuyiMotionIntent;
  const cues=['stop-hand','wave','lower-hand','look-up','point'];
  const activity=[...policy.intents,'step','general','interaction'];
  const allowed=['activity','seconds','prompt','gesture','hand','criteria','limits','targets','scene','space'];
  // One English sentence for a single phase. The cap leaves room for every
  // cue appended later (gesture, held hands, direction, style, counts), so
  // the engine's 512 characters never cut off something the user wrote.
  const promptMax=240;
  const validPrompt=v=>typeof v==='string' && !!v.trim() && v.length<=promptMax && !/[\r\n\0]/.test(v);
  const evaluations=24;
  const capacity=n=>Math.floor(evaluations/n);
  const capabilities={
    action:'Use hyperlink action=brief, brief.phases for ONE continuous take. No top-level prompt. For separate clips use query=actions instead.',
    example:{action:'brief',brief:{phases:[{activity:'walk',seconds:2,criteria:{stepsMin:2,stepsMax:2}},
      {activity:'general',seconds:2,prompt:'The person pulls a car door open with the left hand.'},
      {activity:'general',seconds:2,prompt:'The person ducks, turns and sits down into the low seat.'}],
      samples:3,showAll:true,budget:{generations:1,candidates:3,reviews:3},returnNext:true}},
    activities:activity,gestures:cues,
    prompt:'Optional prompt per phase: one English sentence, at most '+promptMax+' characters, no line breaks. It replaces the built-in wording of that phase. Gesture, held hand, style and requested counts are still added. Use it for whatever the activities cannot say (sink low, open a door, duck, sit), with activity general or interaction. Other activities also check for their own motion. Text steers generation, it is never a check. Phase text skips unrequested stock. A resume without the text returns promptRequired and promptPhases. Put exactly the same sentences back into next.arguments.segments[].text, or send the full brief again.',
    versions:'For N versions use this ONE brief with samples:N, plus showAll:true to preview all of them. At most 24 phase/sample pairs, so 4 versions allow up to 6 phases. A brief has at most 4 reviews, so keep a take within 8 seconds (240 frames) to see 4 versions in full.',
    settings:'Beside phases: transition is the number of frames that lead into each next phase, 1 to 29 (default 5). samples defaults to 1. '+base.settings+
      ' Also accepted as in the full guide: referenceRef, groundMetres, constrained, limits, criteria, targets, biomechanics, rootPath and fixedReach for the whole take. Not accepted: purpose, loopMode.',
    step:'Use activity=step for one foot transfer between two double stances. It fixes the phase to one landing. For repeating locomotion use walk. Check takeoff and landing plus support drift. Specify travel direction separately.',
    dialogue:'For a visible caption, ASR chunk or energy track, call {"action":"suggest","track":"<id>","revision":1,"suggestion":{"mode":"dialogue","cueLayer":1,"beats":[{"cueIndex":0,"edge":"start","action":"point","hand":"left"},{"cueIndex":0,"edge":"end","action":"pause"}]}}. Replace the example beats with ALL requested gestures, step or pause (2 to 8). Optional offsetMs per beat, startMs/endMs on suggestion. Confirm precision and check stock with the editable zero-generation brief. Never infer word boundaries from chunks or sound.',
    rule:'2 to 8 ordered phases. Each 1 to 10 seconds, total at most 900 frames. Use absolute [startFrame,endFrame) throughout. Optional per-phase criteria, limits, targets, scene and space. A fixed walk count uses matching stepsMin and stepsMax, not diffusion steps. Landings need support evidence.',
    gesture:'For hand gestures optional hand defaults to right. Omit hand for look-up. Kinematic cues never certify finger shape, expression or gaze. Inspect every cue.',
    criteria:'Criteria here are hard gates measured inside that phase only. Add a number or count only if the user stated it. See definitions under query=motion. A wrong field is named in the answer, do not read source code.',
    safety:'Use whole-take scene/space checks for boundary crossings. Do not loosen targets or move boundaries to turn a conflict into a pass. Resolve a local problem with an edit and recheck the full source.',
    cost:'Stock first. Optional refs must match the entire take at 30 fps. At most 24 phase/candidate pairs. Defaults: one sample, one preview. Each review covers up to 240 frames. A 10 second take needs two to cover it. Do not auto-resubmit.',
    resume:'Resume by brief.id. Inspect audition.run to see absolute event frames and measurements. Authorization is per next.tool. Review, selection and import are separate decisions.'
  };
  function compile(raw,qualityLimits,sha,wrong=()=>{}) {
    const {phases:input,transition=5,samples=1,...shared}=raw;
    if (!policy.list(input,8) || input.length<2) return wrong('phases','a list of 2 to 8 phases. For one action use activity and seconds instead');
    if (!policy.integer(transition,1,29)) return wrong('transition',policy.whole(1,29));
    const most=Math.min(8,capacity(input.length));
    if (!policy.integer(samples,1,most)) return wrong('samples',policy.whole(1,most)+' with '+input.length+' phases');
    for (const k of ['activity','seconds']) if (Object.hasOwn(shared,k)) return wrong(k,'set in each phase, not for the whole take');
    for (const k of ['purpose','loopMode']) if (Object.hasOwn(shared,k)) return wrong(k,'left out with phases');
    const phases=[],checks=[];
    let frames=0;
    for (const [i,part] of input.entries()) {
      const at='phases['+i+']';
      const bad=[['',()=>policy.fields(part,allowed),'an object with only '+allowed.join(', ')+', none of them null'],
        ['.activity',()=>activity.includes(part.activity),policy.oneOf(activity)],
        ['.seconds',()=>policy.finite(part.seconds,1,10),policy.number(1,10)],
        ['.prompt',()=>part.prompt===undefined || validPrompt(part.prompt),'one English line of at most '+promptMax+' characters'],
        ['.gesture',()=>part.gesture===undefined || cues.includes(part.gesture),policy.oneOf(cues)],
        ['.criteria.pinTargets',()=>part.criteria?.pinTargets===undefined,'left out. Pins are checked on a whole clip without phases'],
        ['.hand',()=>part.hand===undefined || part.gesture && part.gesture!=='look-up' && ['left','right'].includes(part.hand),
          'left or right, together with a hand gesture']].find(([,ok])=>!ok());
      if (bad) return wrong(at+bad[0],bad[2]);
      // The sentence stops here. Only its digest enters the plan, and with
      // it the brief ID, the journal and every later signature.
      const {activity:kind,gesture,hand='right',seconds,prompt,...constraints}=part;
      if (kind==='step') {
        if (part.criteria!==undefined && !policy.criteria(part.criteria)) {
          const [key,limit]=policy.criterionFault(part.criteria);
          return wrong(at+'.criteria'+key,limit);
        }
        if ((part.criteria?.stepsMin??1)!==1 || (part.criteria?.stepsMax??1)!==1)
          return wrong(at+'.criteria.stepsMin and stepsMax','1 or left out for activity step');
        constraints.criteria={...part.criteria,stepsMin:1,stepsMax:1};
      }
      // Reuse the same dimensions and shape checks as a single action. Do
      // not let its implicit duration rule replace a user's shot-level bounds.
      const checked=base.compile({seconds,...constraints},undefined,qualityLimits,sha,undefined,(field,limit)=>wrong(at+'.'+field,limit));
      if (!checked) return;
      const startFrame=frames,endFrame=frames+checked.frames;
      frames=endFrame;
      if (endFrame>900) return wrong('phases','at most 900 frames (30 seconds) in total');
      const windows=[...part.scene||[],...part.space||[],part.criteria?.grip,part.criteria?.carriedBox].filter(Boolean);
      if (windows.some(w=>(w.startFrame??startFrame)<startFrame || (w.endFrame??endFrame)>endFrame ||
          (w.startFrame??startFrame)>=(w.endFrame??endFrame)) ||
          [...part.targets||[],...part.criteria?.trajectoryXZ?.points||[]].some(x=>x.frame<startFrame || x.frame>=endFrame))
        return wrong(at,'checked inside its own frames ['+startFrame+','+endFrame+'). Frames count from the start of the whole take');
      const action=gesture?{gesture,...(gesture==='look-up'?{}:{hand})}:{};
      phases.push({index:phases.length+1,startFrame,endFrame,activity:kind,...action,
        ...(prompt!==undefined?{promptHash:sha(prompt.trim())}:{}),reviewRequired:true});
      const measured=kind==='step' || policy.intents.includes(kind);
      const row={startFrame,endFrame,...(measured?{intent:kind}:{}),...constraints,...action};
      if (!measured && !row.criteria) row.criteria={framesMin:checked.frames};
      checks.push(row);
    }
    const plan=base.compile({...shared,samples},undefined,qualityLimits,sha,frames,wrong);
    if (!plan) return;
    if (plan.refs.length>capacity(input.length)) return wrong('refs','a list of at most '+capacity(input.length)+' takes with '+input.length+' phases');
    const {criteria}=plan.checks;
    if (criteria.framesMin>frames || criteria.framesMax<frames)
      return wrong('criteria.framesMin and framesMax','left out, or allow the '+frames+' frames of the phases');
    Object.assign(criteria,{framesMin:frames,framesMax:frames});
    plan.checks.phases=checks;
    plan.sequence={frames,transition,phases};
    return plan;
  }
  function normalized(plan,i) {
    const p=plan.checks.phases[i],part=plan.sequence.phases[i],lo=p.startFrame,hi=p.endFrame,frames=hi-lo;
    // Project the whole-shot obstacles and contact goals into each local
    // time base before the inexpensive contradictions test.
    const project=rows=>(rows||[]).filter(r=>(r.startFrame??0)<hi && (r.endFrame??hi)>lo)
      .map(r=>({...r,startFrame:Math.max(0,(r.startFrame??lo)-lo),endFrame:Math.min(hi,r.endFrame??hi)-lo}));
    const criteria={...p.criteria};
    for (const k of ['grip','carriedBox']) if (criteria[k]) criteria[k]=project([criteria[k]])[0];
    if (criteria.trajectoryXZ) criteria.trajectoryXZ={...criteria.trajectoryXZ,
      points:criteria.trajectoryXZ.points.map(r=>({...r,frame:r.frame-lo}))};
    const checks={biomechanics:plan.checks.biomechanics,groundMetres:plan.checks.groundMetres,criteria};
    for (const k of ['space','scene']) {
      const rows=project([...(p[k]||[]),...(plan.checks[k]||[])]);
      if (rows.length) checks[k]=rows;
    }
    const targets=[...p.targets||[],...plan.checks.targets||[]].filter(x=>x.frame>=lo && x.frame<hi)
      .map(x=>({...x,frame:x.frame-lo}));
    if (targets.length) checks.targets=targets;
    const limits={...plan.checks.limits};
    for (const [k,max] of Object.entries(p.limits||{})) limits[k]=Math.min(max,limits[k]??max);
    if (Object.keys(limits).length) checks.limits=limits;
    // A gesture by itself has no object contact. Timed contact and collision
    // checks still apply whenever specified.
    const kind=part.activity==='step'?'walk':part.activity==='interaction' && (part.gesture || !targets.length && !checks.scene)?'general':part.activity;
    return {...plan,promptHash:part.promptHash,activity:kind,checks,frames,seconds:frames/30,rootPath:undefined,
      fixedReach:project(plan.fixedReach),constrained:false};
  }
  function blockers(plan,output) {
    const failures=[];
    plan.sequence.phases.forEach((p,i)=>{
      const reasons=base.blockers(normalized(plan,i));
      if (reasons.length) failures.push({index:p.index,reasons});
    });
    if (failures.length) output.phaseBlockers=failures;
    return failures.flatMap(p=>p.reasons);
  }
  function phrase(p,local,plan,i,prompt) {
    let text=base.promptFor(local,prompt);
    const custom=!!p.promptHash;
    // Keep the user's sentence apart from the cues that follow it.
    if (custom && text && !/[.!?]$/.test(text)) text+='.';
    if (!custom && p.activity==='run') text='The person accelerates into a run and continues forward.';
    if (!custom && p.activity==='stop') text='The person brakes promptly to a complete stop and stays balanced and still.';
    if (!custom && p.activity==='turn') {
      const c=local.checks.criteria;
      const lo=c.turnMinDegrees,hi=c.turnMaxDegrees;
      const direction=lo>0?' left':hi<0?' right':'';
      const amount=Number.isFinite(lo) && Number.isFinite(hi) && direction?
        ' about '+Math.round(Math.abs((lo+hi)/2))+' degrees':'';
      text='The person turns'+amount+direction+' in place and settles.';
    }
    // Bridge explicit raise/lower beats without inserting free arm swing
    // in the middle. An unrelated gesture with that hand ends the hold.
    const phases=plan.sequence.phases;
    const held=[];
    for (const side of ['left','right']) {
      const uses=q=>q.hand===side;
      const busy=local.checks.scene?.some(r=>r.mode==='contact' && r.joint===side+'-hand') ||
        local.checks.targets?.some(r=>r.joint===side+'-hand') || local.checks.criteria.grip ||
        local.checks.criteria.carriedBox;
      if (!busy && p.hand!==side && phases.slice(0,i).reverse().find(uses)?.gesture==='stop-hand' &&
          phases.slice(i+1).find(uses)?.gesture==='lower-hand') held.push(side);
    }
    if (!custom && (held.length || p.gesture || local.checks.scene?.some(r=>r.mode==='contact' && r.joint.endsWith('-hand')) ||
        local.checks.targets?.some(r=>r.joint.endsWith('-hand')))) {
      text=text.replace(' and relaxed arm swing','').replace(' and a natural arm swing','');
    }
    if (p.gesture) {
      const hand='the '+p.hand+' hand';
      const gesture={'stop-hand':'raises '+hand+' with the palm outward to signal stop',
        wave:'raises '+hand+' and waves it side to side',point:'extends '+hand+' to point ahead',
        'lower-hand':'gently lowers '+hand+' to the side','look-up':'lifts the head and looks up'}[p.gesture];
      const c=local.checks.criteria;
      const stationary=!custom && p.activity==='interaction' && !local.checks.scene && !local.checks.targets && !local.checks.space &&
        !c.trajectoryXZ && !plan.rootPath && !c.grip && !c.carriedBox &&
        !(c.stepsMin>0 || c.displacementMinMetres>0 || c.pathMinMetres>0 || c.startSpeedMin>0 ||
          c.forwardMinFraction>0 || c.forwardMaxFraction<0 || c.riseMinMetres>0 || c.apexMinMetres>0);
      text=(!custom && (p.activity==='general' || p.activity==='interaction')?'':text+' ')+
        (stationary?'Standing in place with both feet planted, the person ':'The person ')+gesture+'.';
    }
    for (const side of held) text+=' Keep the '+side+' hand raised, palm outward.';
    return text;
  }
  // Prompts are supplied again for each plan, like the top-level prompt of a
  // single clip. A missing one leaves a gap that is named, never filled in.
  const custom=plan=>!!plan.sequence?.phases.some(p=>p.promptHash);
  const missing=(plan,prompts)=>plan.sequence.phases.filter((p,i)=>p.promptHash && !prompts?.[i]?.trim()).map(p=>p.index);
  const replaceText=(plan,segments,text)=>segments.map((s,i)=>
    plan.sequence.phases[i].promptHash?{...s,text:text(plan.sequence.phases[i],i)}:s);
  // The caller sees and returns its own sentence. The cues are added by us.
  const proposal=(plan,segments,prompts)=>replaceText(plan,segments,(p,i)=>prompts?.[i]?.trim()||'');
  // Bind a ticket to the digests so that it does not depend on whether the
  // text was at hand when the proposal was made.
  const sealed=(plan,required)=>custom(plan) && required.segments?
    {...required,segments:replaceText(plan,required.segments,p=>p.promptHash)}:required;
  const accepts=(plan,segments,sha)=>Array.isArray(segments) && segments.length===plan.sequence.phases.length &&
    plan.sequence.phases.every((p,i)=>typeof segments[i]?.text==='string' &&
      (!p.promptHash || sha(segments[i].text.trim())===p.promptHash));
  function generate(plan,count,round,prompts) {
    const args=base.generation(plan,count,round,base.promptFor(plan));
    if (!args) return;
    args.transition=plan.sequence.transition;
    args.segments=plan.sequence.phases.map((p,i)=>{
      const local=normalized(plan,i);
      const [segment]=base.generation(local,1,round,phrase(p,local,plan,i,prompts?.[i])).segments;
      return segment;
    });
    return args;
  }
  function notes(plan,output) {
    output.sequence={...plan.sequence,phases:plan.sequence.phases.map(({promptHash,...p})=>
      promptHash?{...p,customPrompt:true}:p)};
    if (custom(plan))
      output.guidance.push('Phase text guides the generator. No check confirms it. Compare each marked range with what was asked.');
    output.guidance.push('Check transitions at the marked source frames. Verify timing, stops and hand gestures on the character.');
    if (plan.sequence.phases.some(p=>p.activity==='interaction' && !p.gesture))
      output.guidance.push('Unspecified interactions need contact and prop evidence before functional use.');
    output.estimate.reviewsNeeded=Math.ceil(plan.frames/240);
  }
  function range(frames,start) {
    const left=frames-start;
    // The renderer accepts at least three frames. Leave a valid final slice
    // when the natural 8-second boundary would strand one or two frames.
    const size=left>240 && left<243?left-3:Math.min(left,240);
    return {startFrame:start,endFrame:start+size};
  }
  function supports(plan,properties) {
    if (plan.actions) return plan.actions.every(r=>supports(r,properties));
    const counts=c=>c?.stepsMin!==undefined || c?.stepsMax!==undefined;
    const feet=(c,props)=>c?.maxSixPointPenetrationMetres===undefined ||
      !!props?.criteria?.properties?.maxSixPointPenetrationMetres;
    if (!feet(plan.checks?.criteria,properties)) return false;
    if (plan.checks?.criteria?.pinTargets!==undefined && !properties?.criteria?.properties?.pinTargets) return false;
    if (counts(plan.checks?.criteria) && (!properties?.criteria?.properties?.stepsMin ||
        !properties.criteria.properties.stepsMax)) return false;
    if (!plan.sequence) return true;
    const shape=properties?.phases?.items?.properties;
    return !!shape?.startFrame && !!shape.endFrame && plan.checks.phases.every(p=>
      feet(p.criteria,shape) &&
      (p.intent!=='step' || shape.intent?.enum?.includes('step')) &&
      (!p.gesture || shape.gesture?.enum?.includes(p.gesture) && (!p.hand || shape.hand?.enum?.includes(p.hand))) &&
      (!counts(p.criteria) || shape.criteria?.properties?.stepsMin && shape.criteria.properties.stepsMax));
  }
  return Object.freeze({capabilities,compile,capacity,blockers,generate,notes,range,supports,
    custom,missing,proposal,sealed,accepts,promptMax});
})();
