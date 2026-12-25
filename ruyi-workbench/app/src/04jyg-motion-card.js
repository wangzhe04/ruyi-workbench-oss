// What a motion job will make, in numbers and names, for the card that asks the user before it starts.
// No sentence here: public/js/motion-card.js says it in both languages. What a call does not state is left out and never
// guessed. `adds`: the job only writes files of its own into a new folder, so the card may drop its warnings. A tool or a
// setting that is not known here takes that away again.
const RuyiMotionCard=(()=>{
  // The settings of each tool that its sentence accounts for (engine 2.0 to 2.3). `nothing`: makes no file at all.
  const words=s=>s.split(' ').filter(Boolean);
  const files='blender unreal glb', limits='scene space biomechanics craft groundMetres';
  const tools={
    kimodo_generate:{adds:true,gpu:true,known:words('model device segments samples seed steps promptBatch transition postprocess standardTPose heading rootMargin guidance weights constraints constraintFile pins quality replaceRange review reviewCandidate scene space biomechanics')},
    kimodo_score:{adds:true,gpu:true,known:words('text motions device')},
    kimodo_convert:{adds:true,known:words('source from to sourceFps zUp mujocoRestZero standardTPose others clipName clips')},
    kimodo_review:{adds:true,known:words('source seconds start fps sourceFps rig facing description passes step focusSeconds view frames viewOnly others views problems film')},
    motion_compose:{adds:true,exports:true,known:words('clips blendFrames stabilizeFeet alignHeading phaseSearchFrames repairScene repair lockFeet repairSeams targets loopMode loopBlendFrames expectedFrames rootMotion repairBiomechanics timeMap '+files+' '+limits)},
    motion_loop:{adds:true,exports:true,known:words('source startFrame endFrame sourceFps loopMode repairScene repair lockFeet blendFrames searchFrames expectedFrames rootMotion repairBiomechanics '+files+' '+limits)},
    motion_keyframe:{adds:true,known:words('frames base continues kits objects poses obstacles contacts ballistic offsets flow layers style tempo chains face speech surface characterScale draft rootMotion groundMetres '+files)},
    motion_scene:{adds:true,known:words('performers frames tempo objects obstacles kits touches reactions rootMotion groundMetres '+files)},
    motion_fit:{adds:true,known:words('source example request from kits rounds draft retime variants')},
    motion_perform:{adds:true,known:words('source style alive accents tempo chains face speech keep rootMotion groundMetres blender unreal')},
    motion_follow:{adds:true,known:words('source previous shots cameras proportions notes starts effort')},
    motion_listen:{adds:true,known:words('source bpm beatsPerBar words')},
    motion_analyze:{adds:true,known:words('source startFrame endFrame sourceFps loopMode targets limits interaction '+limits)},
    motion_audition:{adds:true,known:words('motions sourceFps loopMode targets limits reference intent phases suggestTimeMap criteria briefId '+limits)},
    motion_asset_inspect:{adds:true,known:words('source bvhUp bvhForward buffers sourceFps facing scale mapping')},
    motion_asset_import:{adds:true,known:words('source bvhUp bvhForward buffers sourceFps facing scale mapping startFrame endFrame action slot armature scene rootMotion groundOffsetMetres '+files)},
    motion_asset_ue:{known:words('alias assetSha256 startFrame endFrame fps')},
    motion_editor_import:{known:words('project expectedRevision verifyOnlyId source')},
    motion_editor_playback:{known:words('project expectedRevision actions blendFrames')},
    motion_editor_inspect:{nothing:true,known:words('project asset')},
    kimodo_info:{nothing:true,known:words('schemaTool sections offset')},
    kimodo_status:{nothing:true,known:words('id wait scope')},
    kimodo_cancel:{known:words('id')},
    motion_plan:{nothing:true}, motion_guide:{nothing:true},
  };
  const everywhere=['idempotencyKey','expectedSources','priority'];
  // Inside a setting: the names, and where the sentence depends on it the values. A new value is as unknown as a new name.
  const inside={quality:words('mode attempts targetAccepted maxTotalSamples maxSeconds groundMetres maxRootStepMetres peakRotationDegrees maxContactStepMetres maxContactDriftMetres maxContactPathMetres maxPenetrationMetres maxRootAcceleration peakAngularSpeedDegrees'),
    replaceRange:words('source startFrame endFrame blendFrames bodyPart strength'),segments:words('text seconds'),promptBatch:words('quality maxSeconds'),
    clips:words('source startFrame endFrame sourceFps speed repeat blendFrames name')};
  const values={device:words('auto cuda cpu'),to:words('kimodo soma-bvh g1-csv amass glb'),effort:words('draft final')};
  const parts=words('fullbody upper-body lower-body head left-arm right-arm left-leg right-leg left-hand right-hand');
  function unfamiliar(tool,a) {
    if (!tool.known) return false;
    return Object.entries(a).some(([name,value])=>!tool.known.includes(name) && !everywhere.includes(name) ||
      Object.hasOwn(values,name) && !values[name].includes(value) ||
      Object.hasOwn(inside,name) && [value].flat().some(row=>row && typeof row==='object' && Object.keys(row).some(key=>!inside[name].includes(key)))) ||
      a.replaceRange?.bodyPart!==undefined && !parts.includes(a.replaceRange.bodyPart) || a.quality?.mode!==undefined && !['strict','per_candidate'].includes(a.quality.mode);
  }
  // The kind of a thing by its preset.
  const things={car:words('compact motorbike pickup sedan sports supercar suv van'),door:['house-door'],chair:['chair','stool'],
    ladder:['ladder'],cupboard:['cupboard','drawer']};
  const performance=['style','alive','accents','tempo','chains','face','speech'];
  const list=v=>Array.isArray(v)?v:[], object=v=>v && typeof v==='object' && !Array.isArray(v)?v:{};
  const count=v=>Number.isSafeInteger(v) && v>0?v:undefined, amount=v=>Number.isFinite(v) && v>0?v:undefined;
  const seconds=frames=>count(frames) && Math.round(frames/3)/10;
  const nameOf=file=>typeof file==='string'?path.win32.basename(file).slice(0,120):'';
  const scenic=file=>typeof file==='string' && /(?:^|[\\/])scene\.json$/i.test(file);
  const given=v=>v!==undefined && v!==null && v!==false && v!=='' && !(Array.isArray(v) && !v.length);
  const filled=facts=>Object.fromEntries(Object.entries(facts).filter(([,v])=>given(v)));

  // The take a job starts from, as the records of this project know it: when it was filed, which take of how many, who.
  async function origin(file,source) {
    const job=await source(file).catch(()=>null);
    if (!job) return filled({file:nameOf(file)});
    for (const row of job.rows) {
      const a=row.artifacts?.find(x=>x.path===file);
      if (!a) continue;
      const takes=row.artifacts.filter(x=>x.role==='master' && x.type==='motion.clip').length;
      return filled({at:row.created,take:row.operation!=='motion_fit' && takes>1 && a.candidate,who:a.performer,seconds:seconds(a.frames),draft:RuyiMotionEvidence.draft(row)});
    }
    return {unknown:true};
  }
  function make(a) {
    const segments=list(a.segments), quality=a.quality && object(a.quality), each=quality?.mode==='per_candidate';
    const total=segments.reduce((sum,s)=>sum+(amount(s?.seconds)||0),0), batch=a.promptBatch!==undefined;
    // Strict checks take or refuse a whole batch. With per_candidate only what is missing is made again.
    const hard=[a.scene,a.space].some(v=>list(v).length) || list(object(a.biomechanics).limits).some(l=>l?.kind==='hard');
    const tries=quality?count(quality.attempts)||(each?4:1):1, samples=count(a.samples), wanted=each && count(quality.targetAccepted)||samples;
    const most=quality && samples && (each && count(quality.maxTotalSamples) || tries*samples);
    return {versions:batch?1:wanted,different:batch && segments.length,seconds:Math.round(total*10)/10,parts:!batch && segments.length>1 && segments.length,
      passing:each?'each':(!!quality || hard) && 'all', most:tries>1 && most, preview:a.review===true,
      text:segments.map(s=>typeof s?.text==='string'?s.text:'').filter(Boolean),
      // Versions × frames × steps: far more than a usual job (one version of four seconds with 100 steps is 12,000).
      big:(most||wanted||1)*Math.max(total,a.replaceRange?1:0)*30*(count(a.steps)||100)>=150000};
  }
  async function facts(name,args,{source=async()=>null,stage='',about='',project=async()=>null}={}) {
    const tool=Object.hasOwn(tools,name)?tools[name]:null, a=object(args);
    if (!tool) return {kind:'unknown',tool:String(name||'').slice(0,80)};
    const strange=unfamiliar(tool,a);
    const from=file=>origin(file,source), exported=['blender','unreal'].filter(k=>a[k]===true || tool.exports && a[k]===undefined).concat(a.glb===true?['glb']:[]);
    const base=filled({adds:!strange && (tool.adds || tool.nothing),nothing:tool.nothing && !strange,strange,
      exports:exported,gpu:tool.gpu && (a.device==='cpu'?'':a.device==='cuda'?'yes':'maybe'),
      steps:count(a.steps),device:typeof a.device==='string' && a.device});
    const told=async()=>{
      if (name==='kimodo_generate') {
        const range=a.replaceRange && object(a.replaceRange), made=make(a);
        if (!range) return {kind:made.different?'several':'make',about,...made};
        const {parts,seconds:_,...rest}=made;
        return {kind:'redo',...rest,start:Math.round(range.startFrame/3)/10,end:Math.round(range.endFrame/3)/10,
          part:range.bodyPart!=='fullbody' && range.bodyPart,from:await from(range.source)};
      }
      if (name==='kimodo_score') return {kind:'compare',motions:list(a.motions).length,text:typeof a.text==='string'?[a.text]:[]};
      if (name==='kimodo_convert') return {kind:'convert',to:a.to,motions:1+list(a.clips).length+list(a.others).length,from:await from(a.source)};
      if (name==='kimodo_review') {
        const video=/\.(?:mp4|mov|webm|mkv|avi)$/i.test(String(a.source||'')), film=!a.viewOnly && !(list(a.views).length || a.problems===true) || a.film===true;
        const start=Number.isFinite(a.start) && a.start>0?a.start:0, origin=await from(a.source), end=amount(a.seconds) && Math.min(start+a.seconds,origin.seconds||Infinity);
        // The whole take needs no span.
        const span=!video && film && end && (start>0 || end<(origin.seconds??Infinity));
        return {kind:video?'video':a.viewOnly===true?'view':film?'film':'pictures',...(span?{start:Math.round(start*10)/10,end:Math.round(end*10)/10}:{}),from:origin};
      }
      if (name==='motion_compose') {
        const clips=list(a.clips).map(object), only=clips.length===1 && clips[0], origins=await Promise.all([...new Set(clips.map(c=>c.source))].slice(0,1).map(from));
        const whole=only && ['startFrame','endFrame','speed','repeat'].every(k=>only[k]===undefined);
        const changes=Object.keys(a).some(k=>!['clips','expectedFrames','rootMotion','blender','unreal','glb',...everywhere].includes(k) && given(a[k])), each=scenic(only?.source);
        const length=seconds(a.expectedFrames) || whole && !a.loopMode && origins[0]?.seconds;
        return {kind:clips.length>1?'join':a.timeMap || only && only.speed!==undefined && !changes?'speed':stage==='repair'?'repair':whole && !changes?'export':'edit',
          motions:clips.length>1 && clips.length,seconds:length,open:!length,each,from:origins[0]};
      }
      if (name==='motion_loop') return {kind:'loop',each:scenic(a.source),from:await from(a.source)};
      if (name==='motion_keyframe') {
        const on=a.base?object(a.base).source:a.continues?object(a.continues).source:undefined, length=seconds(a.frames);
        return {kind:a.base?'change':a.continues?'continue':'poses',poses:list(a.poses).length,seconds:length,open:!length && !a.base,draft:a.draft===true,from:on && await from(on)};
      }
      if (name==='motion_scene') return {kind:'scene',people:Object.keys(object(a.performers)).length,seconds:seconds(a.frames)};
      if (name==='motion_fit') {
        const kits=list(a.kits), kindOf=preset=>Object.keys(things).find(k=>things[k].includes(preset))||'other';
        return {kind:'fit',things:kits.length,which:[...new Set(kits.map(k=>kindOf(k?.preset)))],draft:a.draft===true,
          from:a.source?await from(a.source):filled({example:a.example && nameOf(a.example),poses:!a.example})};
      }
      if (name==='motion_perform') return {kind:'perform',changes:performance.filter(k=>given(a[k])),from:await from(a.source)};
      if (name==='motion_follow') return {kind:'follow',draft:a.effort==='draft',from:{file:nameOf(a.source)}};
      if (name==='motion_analyze') return {kind:'check',motions:1,from:await from(a.source)};
      if (name==='motion_audition') return {kind:'check',motions:list(a.motions).length};
      if (name==='motion_listen') return {kind:'listen',from:{file:nameOf(a.source)}};
      if (name==='motion_asset_inspect') return {kind:'inspect',from:{file:nameOf(a.source)}};
      if (name==='motion_asset_import') return {kind:'import',from:{file:nameOf(a.source)}};
      if (name==='motion_asset_ue') return {kind:'unreal'};
      if (name==='motion_editor_inspect') return {kind:'project',project:nameOf(a.project)};
      if (name==='motion_editor_import' || name==='motion_editor_playback') {
        const program=(await project(a.project).catch(()=>null))?.engine;
        return {kind:name==='motion_editor_playback'?'set':a.verifyOnlyId?'verify':'add',project:nameOf(a.project),
          program:['ue','godot','blender'].includes(program) && program,items:list(a.actions).length,from:name==='motion_editor_import' && !a.verifyOnlyId && await from(a.source)};
      }
      return {kind:{kimodo_info:'state',kimodo_status:'state',kimodo_cancel:'stop'}[name]||'advice'};
    };
    return {...base,...filled(await told()),tool:name};
  }
  return Object.freeze({facts,tools});
})();
