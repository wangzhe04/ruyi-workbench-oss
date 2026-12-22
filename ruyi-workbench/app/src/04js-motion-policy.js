// Host-side bounds match the 2.0 worker. Keep executable planning parameters
// separate from measured outputs, free-form prompts, paths and editor grants.
const RuyiMotionPolicy=(()=>{
  const finite=(n,lo,hi)=>Number.isFinite(n) && n>=lo && n<=hi;
  const integer=(n,lo,hi)=>Number.isSafeInteger(n) && finite(n,lo,hi);
  const fields=(v,keys)=>!!v && typeof v==='object' && !Array.isArray(v) &&
    Object.keys(v).every(k=>keys.includes(k) && v[k]!==null && v[k]!==undefined);
  const list=(v,max)=>Array.isArray(v) && integer(v.length,1,max);
  const vector=v=>Array.isArray(v) && v.length===3 && v.every(n=>finite(n,-10000,10000));
  // Limits in words, for the answer to a request that breaks one.
  const number=(lo,hi)=>'a number from '+lo+' to '+hi, whole=(lo,hi)=>lo===hi?String(lo):'a whole number from '+lo+' to '+hi;
  const oneOf=names=>'one of '+names.join(', ');
  // The first row of a list that fails on its own, as [2]. Empty when only the whole list is wrong.
  const rowOf=(rows,test)=>{
    const i=Array.isArray(rows)?rows.findIndex(r=>!test([r])):-1;
    return i<0?'':'['+i+']';
  };
  const effectors=['left-hand','right-hand','left-foot','right-foot'];
  const joints=['body','pelvis','head','torso','left-arm','right-arm','left-leg','right-leg',...effectors];
  const spaceKeys=['joint','mode','startFrame','endFrame','position','boxMin','boxMax','radiusMetres','toleranceMetres'];
  function space(rows) {
    return list(rows,24) && rows.every(r=>fields(r,spaceKeys) && joints.includes(r.joint) &&
      integer(r.startFrame??0,0,9599) && integer(r.endFrame??9600,(r.startFrame??0)+1,9600) &&
      finite(r.toleranceMetres??0,0,.25) &&
      (r.mode==='reach' ? effectors.includes(r.joint) && r.radiusMetres===undefined :
        ['inside','avoid'].includes(r.mode) && !r.position && finite(r.radiusMetres,0,.5) && r.radiusMetres>0) &&
      (r.position!==undefined ? vector(r.position) && !r.boxMin && !r.boxMax :
        vector(r.boxMin) && vector(r.boxMax) && r.boxMin.every((n,i)=>n<r.boxMax[i])));
  }
  const activities=['general','idle','walk','run','turn','jump','interaction','dance','stop','slide'];
  const styles=['neutral','restrained','expressive'];
  const intents=['idle','walk','run','turn','stop','jump','slide'];
  const both=labels=>['left','right'].flatMap(s=>labels.map(x=>s+x));
  const bones=['lowerSpine','middleSpine','upperSpine','neck',...both(['UpperArm','Forearm','Wrist','Thigh','Shin','Ankle'])];
  const angles=[...both(['ElbowFlexion','KneeFlexion']),'trunkLean','pelvisTilt','shoulderTilt','shoulderPelvisYaw',
    ...bones.flatMap(b=>[b+'Swing',b+'Twist'])];
  const bounds={minDegrees:[-180,180],maxDegrees:[-180,180],maxSpeedDegreesPerSecond:[0,43200],maxChangeDegreesPerFrame:[0,180]};
  const checkKeys=['metric','kind','weight',...Object.keys(bounds)];
  function biomechanics(v) {
    if (!fields(v,['activity','style','limits']) || !activities.includes(v.activity??'general') ||
        !styles.includes(v.style??'neutral')) return false;
    if (!v.limits) return v.limits===undefined;
    const used=new Set();
    return list(v.limits,24) && v.limits.every(r=>{
      if (!fields(r,checkKeys) || !angles.includes(r.metric) || !['hard','soft'].includes(r.kind) ||
          r.weight!==undefined && (r.kind!=='soft' || !finite(r.weight,.1,10)) ||
          r.minDegrees>r.maxDegrees || !Object.keys(bounds).some(k=>Object.hasOwn(r,k)) ||
          Object.entries(bounds).some(([k,range])=>k in r && !finite(r[k],...range))) return false;
      const key=r.kind+'/'+r.metric;
      if (used.has(key)) return false;
      used.add(key);
      return true;
    });
  }
  const criterionBounds={
    framesMin:[3,9600],framesMax:[3,9600],stepsMin:[0,9600],stepsMax:[0,9600],speedMin:[0,1000],speedMax:[0,1000],
    maxSixPointPenetrationMetres:[0,10],
    startSpeedMin:[0,1000],endSpeedMax:[0,1000],brakingMinFraction:[0,1],
    apexMinMetres:[0,1000],sidewaysMinFraction:[0,1],absTurnMinDegrees:[0,36000],
    forwardMinFraction:[-1,1],forwardMaxFraction:[-1,1],
    turnMinDegrees:[-36000,36000],turnMaxDegrees:[-36000,36000],pathMinMetres:[0,10000],pathMaxMetres:[0,10000],
    displacementMinMetres:[0,10000],displacementMaxMetres:[0,10000],riseMinMetres:[-1000,1000],riseMaxMetres:[-1000,1000],
    maxLoopRootGapMetres:[0,100],maxLoopFootGapMetres:[0,100],maxLoopVelocityGap:[0,1000],
    maxLoopRotationDegrees:[0,180],maxLoopContactMismatch:[0,4]
  };
  function carriedBox(v) {
    return fields(v,['anchor','sizeMetres','offsetMetres','obstacles','toleranceMetres','startFrame','endFrame']) &&
      ['both-hands','left-hand','right-hand'].includes(v.anchor) &&
      vector(v.sizeMetres) && v.sizeMetres.every(n=>n>0 && n<=10) &&
      (v.offsetMetres===undefined || vector(v.offsetMetres) && v.offsetMetres.every(n=>Math.abs(n)<=10)) &&
      integer(v.startFrame??0,0,9599) && integer(v.endFrame??9600,(v.startFrame??0)+1,9600) &&
      finite(v.toleranceMetres??0,0,.25) && list(v.obstacles,24) &&
      v.obstacles.every(b=>fields(b,['boxMin','boxMax']) && vector(b.boxMin) &&
        vector(b.boxMax) && b.boxMin.every((x,i)=>x<b.boxMax[i]));
  }
  const pinTypes=['fullbody','left-hand','right-hand','left-foot','right-foot'];
  const pinOrders=['source_then_target','target_then_source'];
  function pinKey(k) {
    if (!fields(k,['type','sourceFrame','targetFrame','maxDistanceMetres','maxRotationDegrees','join']) ||
        !pinTypes.includes(k.type) || !integer(k.sourceFrame,0,3599) || !integer(k.targetFrame,0,3599) ||
        !finite(k.maxDistanceMetres,0,10) ||
        (k.type==='fullbody' ? !finite(k.maxRotationDegrees,0,180) : k.maxRotationDegrees!==undefined)) return false;
    if (k.join===undefined) return true;
    const j=k.join;
    return fields(j,['order','maxVelocityGapMetresPerSecond','maxAngularGapDegreesPerSecond']) &&
      pinOrders.includes(j.order) && finite(j.maxVelocityGapMetresPerSecond,0,1000) &&
      (k.type==='fullbody' ? finite(j.maxAngularGapDegreesPerSecond,0,21600) :
        j.maxAngularGapDegreesPerSecond===undefined);
  }
  function pinTargets(v) {
    if (!fields(v,['source','keys']) || typeof v.source!=='string' || !v.source ||
        v.source.length>512 || !/\.npz$/i.test(v.source) || /[\\:\0]/.test(v.source) ||
        !v.source.split('/').every(part=>part && part!=='.' && part!=='..') ||
        !list(v.keys,16) || !v.keys.every(pinKey)) return false;
    // A target frame holds either one whole-body pin or distinct end effectors.
    return v.keys.every((k,i)=>v.keys.slice(0,i).every(o=>o.targetFrame!==k.targetFrame ||
      o.type!==k.type && o.type!=='fullbody' && k.type!=='fullbody'));
  }
  const route=v=>list(v,64) && v.every((p,i,points)=>
    fields(p,['frame','x','z']) && integer(p.frame,i?points[i-1].frame+1:0,9599) &&
    finite(p.x,-10000,10000) && finite(p.z,-10000,10000));
  function criteria(v,loopMode) {
    if (!fields(v,['grip','carriedBox','trajectoryXZ','pinTargets',...Object.keys(criterionBounds)]) || !Object.keys(v).length) return false;
    for (const [k,n] of Object.entries(v)) {
      if (k==='trajectoryXZ') {
        if (!fields(n,['points','mode','toleranceMetres']) || !route(n.points) ||
            !['keys','linear'].includes(n.mode) || !finite(n.toleranceMetres,0,1000)) return false;
        continue;
      }
      if (k==='carriedBox') {
        if (!carriedBox(n)) return false;
        continue;
      }
      if (k==='pinTargets') {
        if (!pinTargets(n)) return false;
        continue;
      }
      if (k==='grip') {
        if (!fields(n,['distanceMetres','toleranceMetres','startFrame','endFrame']) ||
            !finite(n.distanceMetres,0,5) || !finite(n.toleranceMetres,0,1) || !integer(n.startFrame??0,0,9599) ||
            !integer(n.endFrame??9600,(n.startFrame??0)+1,9600)) return false;
        continue;
      }
      if (!(k.startsWith('frames')||k.startsWith('steps')||k==='maxLoopContactMismatch'?integer:finite)(n,...criterionBounds[k]) ||
          k.includes('Min') && n>v[k.replace('Min','Max')] || k.startsWith('maxLoop') && !loopMode) return false;
    }
    return true;
  }
  const criterionShapes={
    grip:'{distanceMetres 0 to 5, toleranceMetres 0 to 1, startFrame?, endFrame?}',
    carriedBox:'{anchor: both-hands, left-hand or right-hand, sizeMetres:[x,y,z] up to 10, obstacles:[{boxMin,boxMax}], offsetMetres?, toleranceMetres?, startFrame?, endFrame?}',
    trajectoryXZ:'{points:[{frame,x,z}] with rising frames, mode: keys or linear, toleranceMetres 0 to 1000}',
    pinTargets:'{source: path of a motion.npz, keys:[{type,sourceFrame,targetFrame,maxDistanceMetres,maxRotationDegrees for fullbody only,join?}]}'};
  // The first criterion that criteria() refuses, and what it must be.
  function criterionFault(v,loopMode) {
    if (!v || typeof v!=='object' || Array.isArray(v) || !Object.keys(v).length) return ['','an object with at least one criterion, or left out'];
    for (const [k,n] of Object.entries(v)) {
      if (criteria({[k]:n},loopMode)) continue;
      const range=criterionBounds[k];
      if (!range && !criterionShapes[k]) return [/^[A-Za-z]{1,32}$/.test(k)?'.'+k:' name','left out, there is no such criterion. Known are '+
        [...Object.keys(criterionBounds),...Object.keys(criterionShapes)].join(', ')];
      if (k.startsWith('maxLoop') && !loopMode) return ['.'+k,'used together with loopMode'];
      return ['.'+k,range?(/^(?:frames|steps)/.test(k)||k==='maxLoopContactMismatch'?whole:number)(...range):criterionShapes[k]];
    }
    const pair=Object.keys(v).find(k=>k.includes('Min') && v[k]>v[k.replace('Min','Max')]);
    return ['.'+pair,'no more than '+pair?.replace('Min','Max')];
  }
  return Object.freeze({fields,finite,integer,vector,list,space,spaceKeys,biomechanics,angles,bounds,activities,styles,
    criteria,criterionBounds,criterionFault,joints,effectors,intents,route,pinTargets,number,whole,oneOf,rowOf});
})();
