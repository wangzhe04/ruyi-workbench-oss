// Compile a bounded, user-authored motion brief before costly work. A
// dimensional impossibility is a blocker. A missing artistic preference is
// not. Positions are world-space metres relative to the source origin, Y up.
const RuyiMotionIntent=(()=>{
  const {finite,integer,list,vector,fields,activities,styles,angles,criteria,effectors,number,whole,oneOf,rowOf}=RuyiMotionPolicy;
  const maxima=Object.freeze({generations:3,candidates:12,repairs:3,reviews:4,auditions:8,frameSteps:3600000});
  const purposes=['general','reach','sit','carry','stairs','passage','slide'];
  const schemas=['somaskel77','somaskel30','smplx22','g1skel34'], devices=['auto','cuda','cpu'];
  const hints={
    general:'Check the action and silhouette at the target scale. Compare only clips of the same intent.',
    idle:'Check balanced weight transfer, relaxed changes and the loop. Keep deliberate asymmetry.',
    walk:'Check alternating stance, pelvis and shoulder timing, travel and the support foot. Verify the cycle in motion.',
    run:'Allow flight. Watch landing, cadence and braking. Sparse contact labels cannot certify foot lock.',
    stop:'Check the approach, weight shift, braking and final balance. Preserve the last planted foot.',
    turn:'Check the signed turn, look direction and step pivot. Check shoulder and hip motion separately.',
    jump:'Separate anticipation, takeoff, flight and landing. Floor contact is not expected during flight.',
    interaction:'Bind the contact joint, approach, hold and release frames. Inspect fingers and the prop on the actual rig.',
    dance:'Preserve accents, intended asymmetry and exaggerated timing. Use the chosen reference for soft limits.',
    reach:'Check real contact over the hold, elbow bend, and the approach and release. Reach alone does not imply contact.',
    sit:'Use a pelvis proxy and the seat top. Check foot contact, seat depth and standing clearance on the actual mesh.',
    carry:'Check wrist separation during the hold, shoulder motion and obstacle clearance. Inspect hand and object rotations.',
    stairs:'Check each tread and foot separately, riser clearance and net rise. A single floor plane cannot model steps.',
    passage:'Check the full swept body at narrow turns. Include clothing, carried objects and safety margins in radii.',
    slide:'Preserve intentional gliding. Do not lock the sliding limb or rate it by ordinary walking slip.'
  };
  const labels={
    general:'A person moves naturally.',idle:'A person stands at ease, subtly shifting weight.',
    walk:'A person walks forward naturally with alternating steps and relaxed arm swing.',
    run:'A person runs forward with quick strides and a natural arm swing.',
    stop:'A person takes a few quick steps, brakes and comes to a balanced stop.',
    turn:'A person turns in place with a step and settles.',
    jump:'A person bends the knees, jumps upward and lands with a controlled recovery.',
    interaction:'A person approaches a target and makes a deliberate contact.',
    dance:'A person dances with rhythmic steps and coordinated upper body motion.',
    slide:'A person glides sideways with deliberate sliding footwork.',
    reach:'A person reaches toward a target, makes contact and holds briefly.',
    carry:'A person carries a box steadily with both hands while walking.',
    stairs:'A person walks up steps with alternating feet.',
    sit:'A person backs up to a seat, bends the hips and knees, sits and settles.',
    passage:'A person carefully walks through a narrow passage.'
  };
  const optionKeys=['activity','style','purpose','seconds','steps','samples','loopMode','skeleton','budget','constrained',
    'query','refs','limits','scene','space','biomechanics','targets','criteria','groundMetres','rootPath','fixedReach',
    'lockFeet','seed','device','referenceRef','pathToleranceMetres','pathMode','showAll'];
  // Fields without a guide entry of their own. Undocumented ones are looked up in the source or sent to the engine instead.
  const settings='Optional fields inside brief, never in next.arguments: steps 1 to 1000 (default 24), seed (42), device auto, cuda or cpu (auto), skeleton '+
    schemas.join(', ')+' (somaskel77), lockFeet true to hold planted feet (false), query words to search stock (at most 128 characters, not with showAll), '+
    'refs with at most 12 takes, each as ref or as path jobs/<id>/.../motion.npz.';
  const pick=(v,keys)=>Object.fromEntries(keys.filter(k=>Object.hasOwn(v,k)).map(k=>[k,v[k]]));
  const flag='true or false', takeRef='rlink:<run>:<index> from the library, or the path jobs/<id>/.../motion.npz of a take with a receipt in this project';
  const window='startFrame?, endFrame?';
  const volume='position:[x,y,z] or boxMin:[x,y,z] with a larger boxMax:[x,y,z]';
  // wrong(field,limit) hears about the first value that fails. An answer that only says no is tried again and again.
  function compile(raw,prompt,qualityLimits,sha,sequenceFrames,wrong=()=>{}) {
    if (!fields(raw,optionKeys)) {
      const empty=raw && Object.keys(raw).every(k=>optionKeys.includes(k)) && Object.keys(raw).find(k=>raw[k]===null || raw[k]===undefined);
      return empty?wrong(empty,'left out when it has no value'):undefined;
    }
    const validRef=r=>typeof r==='string' && /^rlink:[a-f0-9]{32}:\d{1,3}$/.test(r);
    const {activity='general',style='neutral',purpose=activity==='slide'?'slide':'general',seconds=2,steps=24,samples=2,
      query='',refs=[],budget={},showAll=false,constrained=false,skeleton='somaskel77',lockFeet=false,seed=42,device='auto'}=raw;
    const limitKeys=Object.keys(qualityLimits||{}), trajectory=raw.criteria?.trajectoryXZ;
    const {sceneRequest,validTargets,sameSettings}=RuyiMotionEvidence, {space,biomechanics,route}=RuyiMotionPolicy;
    const reach=rows=>list(rows,12) && rows.every(r=>
      fields(r,['joint','anchor','maxMetres','startFrame','endFrame']) && effectors.includes(r.joint) && vector(r.anchor) &&
      finite(r.maxMetres,0,10) && integer(r.startFrame??0,0,9599) && integer(r.endFrame??9600,(r.startFrame??0)+1,9600));
    // [field, check, what it must be]. The third may be a function that finds the exact part.
    const bad=[
      ['prompt',()=>prompt===undefined || typeof prompt==='string' && !!prompt.trim() && prompt.length<=420 && !/[\r\n\0]/.test(prompt),
        'one English line of at most 420 characters'],
      ['activity',()=>activities.includes(activity),oneOf(activities)],['style',()=>styles.includes(style),oneOf(styles)],
      ['purpose',()=>purposes.includes(purpose),oneOf(purposes)],['seconds',()=>finite(seconds,1,10),number(1,10)],
      ['steps',()=>integer(steps,1,1000),whole(1,1000)],['samples',()=>integer(samples,1,8),whole(1,8)],
      ['seed',()=>integer(seed,0,0xffffffff),whole(0,0xffffffff)],['device',()=>devices.includes(device),oneOf(devices)],
      ['skeleton',()=>schemas.includes(skeleton),oneOf(schemas)],['constrained',()=>typeof constrained==='boolean',flag],
      ['lockFeet',()=>typeof lockFeet==='boolean',flag],['showAll',()=>typeof showAll==='boolean',flag],
      ['query',()=>typeof query==='string' && query.length<=128,'text of at most 128 characters'],
      ['refs',()=>Array.isArray(refs) && refs.length<=12,'a list of at most 12 takes, each '+takeRef],
      ['refs',()=>refs.every(validRef),()=>['['+refs.findIndex(r=>!validRef(r))+']',takeRef]],
      ['refs',()=>new Set(refs).size===refs.length,'a list without repeated takes'],
      ['query',()=>!(showAll && query.trim()),'left out with showAll. Name existing takes in refs instead'],
      ['referenceRef',()=>raw.referenceRef===undefined || validRef(raw.referenceRef),takeRef],
      ['budget',()=>fields(budget,Object.keys(maxima)),'an object with only '+Object.keys(maxima).join(', ')],
      ...Object.keys(maxima).map(k=>['budget.'+k,()=>budget[k]===undefined || integer(budget[k],0,maxima[k]),whole(0,maxima[k])]),
      ['loopMode',()=>raw.loopMode===undefined || ['travel','inPlace'].includes(raw.loopMode),'travel or inPlace'],
      ['groundMetres',()=>raw.groundMetres===undefined || finite(raw.groundMetres,-10000,10000),number(-10000,10000)],
      ['biomechanics',()=>raw.biomechanics===undefined || fields(raw.biomechanics,['limits']) && biomechanics(raw.biomechanics),()=>[
        '.limits'+rowOf(raw.biomechanics?.limits,rows=>biomechanics({limits:rows})),
        '{metric (names in query=motion), kind: hard or soft, and at least one of minDegrees, maxDegrees, maxSpeedDegreesPerSecond, maxChangeDegreesPerFrame, weight .1 to 10 for soft only}, each metric and kind once, at most 24']],
      ['space',()=>raw.space===undefined || space(raw.space),()=>[rowOf(raw.space,space),
        '{joint, mode: inside or avoid with radiusMetres above 0 to 0.5, or mode: reach for a hand or foot without a radius, '+volume+', toleranceMetres? 0 to 0.25, '+window+'}, at most 24 rows']],
      ['scene',()=>raw.scene===undefined || sceneRequest(raw.scene),()=>[rowOf(raw.scene,sceneRequest),
        '{joint, mode: contact or avoid, '+volume+' (position for contact only), radiusMetres? and toleranceMetres? 0 to 0.25, '+window+'}, at most 24 rows']],
      ['targets',()=>raw.targets===undefined || validTargets(raw.targets),()=>[rowOf(raw.targets,validTargets),
        '{joint, frame, position:[x,y,z], toleranceMetres? 0 to 10, falloffFrames? 1 to 120}, each joint and frame once, at most 32 rows']],
      ['limits',()=>raw.limits===undefined || fields(raw.limits,limitKeys) && Object.keys(raw.limits).length>0,'an object with at least one of '+limitKeys.join(', ')],
      ...limitKeys.map(k=>['limits.'+k,()=>raw.limits?.[k]===undefined || finite(raw.limits[k],0,qualityLimits[k]),number(0,qualityLimits[k])]),
      ['criteria',()=>raw.criteria===undefined || criteria(raw.criteria,raw.loopMode),()=>RuyiMotionPolicy.criterionFault(raw.criteria,raw.loopMode)],
      ['rootPath',()=>raw.rootPath===undefined || route(raw.rootPath) && raw.rootPath.length>1,'2 to 64 points {frame,x,z} with rising whole frame numbers'],
      ['pathToleranceMetres',()=>raw.pathToleranceMetres===undefined || !!raw.rootPath && finite(raw.pathToleranceMetres,0,1000),number(0,1000)+', together with rootPath'],
      ['pathMode',()=>raw.pathMode===undefined || raw.pathToleranceMetres!==undefined && ['keys','linear'].includes(raw.pathMode),'keys or linear, together with pathToleranceMetres'],
      ['criteria.trajectoryXZ',()=>!trajectory || !raw.rootPath || sameSettings(raw.rootPath,trajectory.points) &&
        (raw.pathToleranceMetres===undefined || raw.pathToleranceMetres===trajectory.toleranceMetres && (raw.pathMode??'keys')===trajectory.mode),
        'the same route as rootPath, pathToleranceMetres and pathMode, or left out'],
      ['fixedReach',()=>raw.fixedReach===undefined || reach(raw.fixedReach),()=>[rowOf(raw.fixedReach,reach),
        '{joint: a hand or foot, anchor:[x,y,z], maxMetres 0 to 10, '+window+'}, at most 12 rows']]
    ].find(([,ok])=>!ok());
    if (bad) {
      const [part,limit]=typeof bad[2]==='function'?bad[2]():['',bad[2]];
      return wrong(bad[0]+part,limit);
    }
    const frames=sequenceFrames??Math.floor(seconds*30+1e-8);
    const rootPath=raw.rootPath||trajectory?.points;
    const views=showAll?Math.min(maxima.reviews,(refs.length||samples)*Math.ceil(frames/240)):1;
    const cap={generations:1,candidates:samples,repairs:1,reviews:views,auditions:3,...budget};
    if (cap.frameSteps===undefined) cap.frameSteps=Math.min(maxima.frameSteps,steps*frames*cap.candidates);
    const checks=pick(raw,['groundMetres','loopMode','limits','scene','space','targets']);
    checks.biomechanics={activity,style,...raw.biomechanics};
    if (RuyiMotionPolicy.intents.includes(activity)) checks.intent=activity;
    checks.criteria={...raw.criteria};
    if (raw.pathToleranceMetres!==undefined) checks.criteria.trajectoryXZ={
      points:raw.rootPath,mode:raw.pathMode??'keys',toleranceMetres:raw.pathToleranceMetres};
    if (!('framesMin' in checks.criteria || 'framesMax' in checks.criteria))
      Object.assign(checks.criteria,{framesMin:frames,framesMax:frames});
    return {version:1,activity,style,purpose,frames,seconds:sequenceFrames?frames/30:seconds,steps,samples,skeleton,budget:cap,refs,lockFeet,constrained,
      device,seed,checks,...(showAll?{showAll}:{}),...(rootPath?{rootPath}:{}),...pick(raw,['fixedReach','referenceRef']),queryHash:sha(query.trim().toLowerCase()),
      ...(prompt!==undefined?{promptHash:sha(prompt.trim())}:{})};
  }
  const distance=(v,w)=>Math.hypot(...v.map((x,i)=>x-w[i]));
  const overlap=(a,b)=>(a.startFrame??0)<(b.endFrame??9600) && (b.startFrame??0)<(a.endFrame??9600);
  function signedGap(p,box) {
    const d=p.map((x,i)=>Math.max(box.boxMin[i]-x,x-box.boxMax[i]));
    return Math.hypot(...d.map(x=>Math.max(0,x)))+Math.min(0,Math.max(...d));
  }
  // At a specified contact the wrist can move only inside its tolerance
  // ball. For two wrists the midpoint can move by at most the mean of the
  // tolerances. Test the prop centre against the expanded obstacle, only
  // when all contact clocks actually overlap. Otherwise let FK decide.
  function impossibleCarry(prop,contacts) {
    if (!prop) return false;
    const points=contacts.filter(r=>r.position && overlap(r,prop));
    const either=prop.anchor==='both-hands';
    for (const a of points) {
      if (a.joint!==(either?'left-hand':prop.anchor)) continue;
      const partners=either?points.filter(r=>r.joint==='right-hand' && overlap(a,r)):[a];
      for (const b of partners) {
        const centre=a.position.map((v,i)=>(v+b.position[i])/2+(prop.offsetMetres?.[i]??0));
        const allowance=((a.toleranceMetres??.005)+(b.toleranceMetres??.005))/2+(prop.toleranceMetres??0);
        if (prop.obstacles.some(o=>-signedGap(centre,{
          boxMin:o.boxMin.map((x,i)=>x-prop.sizeMetres[i]/2),
          boxMax:o.boxMax.map((x,i)=>x+prop.sizeMetres[i]/2)
        })>allowance+1e-6)) return true;
      }
    }
    return false;
  }
  function blockers(plan) {
    const {activity,purpose,frames,skeleton,checks,constrained,lockFeet}=plan;
    const {biomechanics,criteria:c,limits,groundMetres,targets=[],scene=[],space=[]}=checks;
    const reasons=new Set();
    const fixed=plan.fixedReach||[], points=targets.map(t=>({...t,mode:'contact',startFrame:t.frame,
      endFrame:t.frame+1,toleranceMetres:t.toleranceMetres??.02}));
    const contacts=[...scene.filter(r=>r.mode==='contact'),...points];
    const prop=c.carriedBox;
    if (plan.rootPath?.at(-1).frame>=frames) reasons.add('window_outside_motion');
    if (impossibleCarry(prop,contacts)) reasons.add('contact_blocked');
    if (plan.referenceRef && plan.refs.includes(plan.referenceRef)) reasons.add('duplicate_reference');
    if (plan.referenceRef && skeleton==='g1skel34') reasons.add('unsupported_rig');
    if ((activity==='interaction' && purpose!=='carry' || ['reach','sit','stairs'].includes(purpose)) && !contacts.length ||
        purpose==='reach' && !contacts.some(r=>r.joint.endsWith('-hand')) ||
        purpose==='sit' && !contacts.some(r=>r.joint==='pelvis') ||
        purpose==='stairs' && !contacts.some(r=>r.joint.endsWith('-foot')) ||
        purpose==='carry' && (prop && prop.anchor!=='both-hands' ?
          !contacts.some(r=>r.joint===prop.anchor && overlap(r,prop)) :
          !(c.grip && (!prop || overlap(c.grip,prop))) && !['left-hand','right-hand'].every(k=>
            contacts.some(r=>r.joint===k && (!prop || overlap(r,prop)))))) reasons.add('missing_contact');
    if ((constrained || purpose==='passage') && !space.some(r=>r.mode!=='reach')) reasons.add('missing_space');
    if ((limits?.maxPenetrationMetres!==undefined || c.maxSixPointPenetrationMetres!==undefined) &&
        groundMetres===undefined) reasons.add('ground_required');
    if (c.maxSixPointPenetrationMetres!==undefined && skeleton!=='somaskel77') reasons.add('unsupported_rig');
    if (c.pinTargets!==undefined && skeleton!=='somaskel77') reasons.add('unsupported_rig');
    // These are the domains of the measured quantities, not anatomy or an
    // artistic style guide. A soft preference never prevents an audition.
    for (const r of biomechanics.limits||[]) {
      if (r.kind!=='hard') continue;
      if (r.metric.endsWith('Tilt') ? r.minDegrees>90 || r.maxDegrees< -90 :
          r.metric.endsWith('Twist') || r.metric==='shoulderPelvisYaw' ? r.minDegrees===180 :
            r.maxDegrees<0) reasons.add('angle_domain');
    }
    if (lockFeet && (purpose==='slide' || activity==='slide')) reasons.add('intent_conflict');
    if (skeleton==='g1skel34' && (space.some(r=>r.mode==='reach' || ['head','body'].includes(r.joint)) || lockFeet) ||
        biomechanics.limits?.some(r=>r.kind==='hard' && (skeleton==='g1skel34' ||
          skeleton==='smplx22' && r.metric.includes('Wrist')))) reasons.add('unsupported_rig');
    for (const r of [...scene,...points,...space,...fixed,...[c.grip,prop].filter(Boolean)])
      if ((r.endFrame??frames)>frames || (r.startFrame??0)>=frames) reasons.add('window_outside_motion');
    const delta=(frames-1)/30;
    const maxStep=limits?.maxRootStepMetres;
    const signed=Math.max(0,c.forwardMinFraction??0,-(c.forwardMaxFraction??0));
    if (Math.hypot(signed,c.sidewaysMinFraction??0)>1+1e-6) reasons.add('intent_conflict');
    if (maxStep!==undefined && Math.max(c.pathMinMetres??0,c.displacementMinMetres??0,(c.speedMin??0)*delta)>
        maxStep*(frames-1)+1e-6) reasons.add('route_step_conflict');
    if (c.trajectoryXZ) {
      const {points,toleranceMetres:t}=c.trajectoryXZ;
      const from=points[0],to=points.at(-1);
      const travel=(a,b)=>Math.hypot(b.x-a.x,b.z-a.z);
      // Each target admits a disk, so any ordered pair gives a safe lower
      // bound even when consecutive disks overlap. Find the strongest sum
      // over disjoint subintervals. Do not assume straight-line execution.
      const lower=points.map(()=>0);
      for (let i=1;i<points.length;i++) for (let j=0;j<i;j++) {
        const need=Math.max(0,travel(points[j],points[i])-2*t);
        lower[i]=Math.max(lower[i],lower[j]+need);
        if (maxStep!==undefined && need>maxStep*(points[i].frame-points[j].frame)+1e-6)
          reasons.add('route_step_conflict');
      }
      const minPath=lower.at(-1);
      if (minPath>c.pathMaxMetres+1e-6 || minPath>c.speedMax*delta+1e-6 ||
          !from.frame && to.frame===frames-1 && (travel(from,to)-2*t>c.displacementMaxMetres+1e-6 ||
            travel(from,to)+2*t<c.displacementMinMetres-1e-6)) reasons.add('intent_conflict');
    }
    if (c.framesMin>frames || c.framesMax<frames || c.stepsMin>frames || c.displacementMinMetres>c.pathMaxMetres ||
        c.pathMinMetres>c.speedMax*delta || c.displacementMinMetres>c.speedMax*delta ||
        c.pathMaxMetres<c.speedMin*delta || c.absTurnMinDegrees>Math.max(Math.abs(c.turnMinDegrees),Math.abs(c.turnMaxDegrees)))
      reasons.add('intent_conflict');
    const inside=space.filter(r=>r.mode==='inside');
    for (const a of inside) for (const b of inside) {
      if (a.joint!==b.joint || !overlap(a,b)) continue;
      if (a.boxMin.some((x,i)=>x+a.radiusMetres-(a.toleranceMetres??0)>
          b.boxMax[i]-b.radiusMetres+(b.toleranceMetres??0)+1e-9)) reasons.add('box_too_small');
    }
    for (const a of contacts) {
      if (!a.position) continue;
      const tol=a.toleranceMetres??.005;
      for (const b of contacts) {
        if (a.joint===b.joint && a!==b && overlap(a,b)) {
          const error=b.position?distance(a.position,b.position):Math.abs(signedGap(a.position,b)-(b.radiusMetres??0));
          if (error>tol+(b.toleranceMetres??.005)+1e-9) reasons.add('contact_conflict');
        }
        if (c.grip && a.joint==='left-hand' && b.joint==='right-hand' && b.position && overlap(a,b) &&
            overlap(a,c.grip) && overlap(b,c.grip) &&
            Math.abs(distance(a.position,b.position)-c.grip.distanceMetres)>tol+(b.toleranceMetres??.005)+c.grip.toleranceMetres+1e-9)
          reasons.add('contact_conflict');
      }
      for (const b of fixed) if (b.joint===a.joint && overlap(a,b) &&
          distance(a.position,b.anchor)>b.maxMetres+tol+1e-9) reasons.add('reach_exceeded');
      for (const b of [...scene.filter(r=>r.mode==='avoid'),...space.filter(r=>r.mode!=='reach')]) {
        if (!overlap(a,b) || b.joint!==a.joint && b.joint!=='body') continue;
        const allowance=tol+(b.toleranceMetres??(scene.includes(b) ? .005 : 0));
        const residual=b.mode==='inside'?Math.max(...a.position.map((v,i)=>Math.max(b.boxMin[i]-v,v-b.boxMax[i]))):
          -signedGap(a.position,b);
        if (residual+(b.radiusMetres??0)>allowance+1e-9) reasons.add('contact_blocked');
      }
    }
    return [...reasons];
  }
  function guide(plan) {
    const guidance=[hints[plan.activity],...(plan.purpose==='general'?[]:[hints[plan.purpose]])];
    const criteria=plan.checks.criteria;
    if (criteria.forwardMinFraction!==undefined || criteria.forwardMaxFraction!==undefined)
      guidance.push('Check signed horizontal travel in the moving hips frame. A stationary clip cannot prove forward or backward travel.');
    if (plan.rootPath && !plan.checks.criteria.trajectoryXZ)
      guidance.push('rootPath guides the generator. Specify pathToleranceMetres to check the actual XZ route on every candidate.');
    if (criteria.pinTargets)
      guidance.push('Reuse an approved 30 fps somaskel77 master for pinTargets. Check every pinned pose and the splice direction and speed; the source path is bound to its SHA-256 in expectedSources.');
    return [...new Set(guidance)];
  }
  function promptFor(plan,prompt) {
    if (plan.promptHash) return prompt?.trim()||'';
    const c=plan.checks.criteria;
    if (plan.activity==='walk' && plan.purpose==='general' && c.stepsMax===1 && c.stepsMin===1)
      return 'From a standstill the person shifts weight, steps forward once and stops with the other foot planted.';
    if (plan.purpose==='carry' && plan.checks.criteria.carriedBox && plan.checks.criteria.carriedBox.anchor!=='both-hands')
      return 'A person carries an object steadily with the '+plan.checks.criteria.carriedBox.anchor.replace('-',' ')+'.';
    return plan.purpose!=='general' && labels[plan.purpose] || labels[plan.activity];
  }
  function generation(plan,count,round,text) {
    const model={somaskel77:'Kimodo-SOMA-RP-v1.2',smplx22:'Kimodo-SMPLX-RP-v1',g1skel34:'Kimodo-G1-RP-v1'}[plan.skeleton];
    if (!model) return;
    const {checks,steps,device,seed,rootPath}=plan;
    // A draft that needs IK is still a draft. Hard scene, wrist and numerical
    // bounds are re-evaluated together on the *whole* NPZ before review.
    // With showAll every sample is delivered, including those that miss.
    const canEdit=plan.budget.repairs>0 || !!plan.showAll;
    const cues=[];
    if (checks.criteria.forwardMaxFraction<0) {
      if (!plan.promptHash) text=text.replace(/\bforward\b/g,'backward');
      if (!/\bbackwards?\b/i.test(text)) cues.push('Travel backward relative to the facing direction.');
    } else if (checks.criteria.forwardMinFraction>0 && !/\bforward\b/i.test(text))
      cues.push('Travel forward relative to the facing direction.');
    if (plan.style!=='neutral') cues.push(plan.style==='restrained'?'Use restrained gestures.':'Use expressive gestures.');
    // For a take, the step total and the per-phase count are separate
    // measurements. Only the local prompt should prescribe its own steps.
    if (checks.criteria.stepsMin>0 && checks.criteria.stepsMin===checks.criteria.stepsMax &&
        !(checks.criteria.stepsMin===1 && /steps (?:forward|backward) once/.test(text)))
      cues.push(checks.criteria.stepsMin===1?'Take exactly one step and settle.':
        'Take exactly '+checks.criteria.stepsMin+' distinct steps.');
    if (plan.activity==='turn' && (checks.criteria.turnMinDegrees>0 || checks.criteria.turnMaxDegrees<0))
      cues.push(checks.criteria.turnMinDegrees>0?'Turn left.':'Turn right.');
    if (plan.constrained || plan.purpose==='passage') cues.push('Keep the limbs close to the body.');
    if (checks.criteria.grip) cues.push('Keep the hands steady at a fixed distance apart.');
    const hand=(checks.scene||[]).find(r=>r.joint.endsWith('-hand') && r.mode==='contact') ||
      checks.targets?.find(t=>t.joint.endsWith('-hand'));
    if (hand) cues.push('Reach with the '+hand.joint.replace('-',' ')+'.');
    const segments=[{text:[text,...cues].join(' ').slice(0,512),seconds:plan.seconds}];
    const args={segments,samples:count,seed:(seed+round)>>>0,model,steps,device,review:false};
    if (rootPath) args.constraints=[{type:'root2d',frame_indices:rootPath.map(k=>k.frame),smooth_root_2d:rootPath.map(k=>[k.x,k.z])}];
    if (canEdit) {
      const soft=(checks.biomechanics.limits||[]).filter(rule=>rule.kind==='soft');
      args.biomechanics={activity:plan.activity,style:plan.style,...(soft.length?{limits:soft}:{})};
    } else {
      Object.assign(args,pick(checks,['biomechanics','scene','space']));
    }
    // Never allow an internal refill to exceed the reserved candidate count.
    if (!canEdit && (checks.limits || checks.scene || checks.space || checks.biomechanics.limits?.some(r=>r.kind==='hard')))
      args.quality={mode:'per_candidate',attempts:1,targetAccepted:count,maxTotalSamples:count,
        ...checks.limits,...pick(checks,['groundMetres'])};
    return args;
  }
  function repair(plan,row,master) {
    const checks=plan.checks, codes=row.issues.map(r=>r.action);
    if (row.status!=='failed' || row.issueCount>row.issues.length ||
        codes.some(s=>['missing_evidence','sparse_evidence','review_path','review_grip','review_reach','review_space_collision'].includes(s))) return;
    const fix={blender:false,unreal:false,expectedFrames:master.frames,...pick(checks,['groundMetres','biomechanics','space','scene','targets'])};
    let changed=false;
    for (const issue of row.issues) {
      if (issue.action==='review_loop' && checks.loopMode && master.frames>=6) {
        fix.loopMode=checks.loopMode;
      } else if (['review_scene_collision','review_scene_contact'].includes(issue.action) &&
          effectors.includes(issue.joint) && issue.value-issue.limit<=.080001) {
        fix.repairScene=true;
      } else if (issue.action==='review_effector' && fix.targets) {
        // motion_compose applies the entire explicit target list.
      } else if (['review_angle','review_speed','review_change'].includes(issue.action) && angles.includes(issue.metric)) {
        fix.repairBiomechanics=true;
      } else if (['review_ground','review_root','review_acceleration'].includes(issue.action)) {
        fix.repair=true;
      } else if (['review_contact','review_support'].includes(issue.action) && plan.lockFeet) {
        fix.lockFeet=true;
      } else return;
      changed=true;
    }
    if (!changed) return;
    if (plan.skeleton==='g1skel34' && (fix.lockFeet || fix.repairScene || fix.repairBiomechanics || fix.targets)) return;
    return {clips:[{source:master.path}],...fix,expectedSources:{[master.path]:master.sha256}};
  }
  return Object.freeze({optionKeys,settings,maxima,compile,blockers,guide,promptFor,generation,repair,purposes,schemas});
})();
