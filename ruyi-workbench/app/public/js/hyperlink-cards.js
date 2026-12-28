// What every module gets without a line of code of its own: a card for its results, state while it runs, comparison and
// a place on the timeline. The module is only known by its declaration. Every name and text it sends is plain text.
import { el, fmtBytes } from './util.js';
import { hasTranslation, ownName } from './i18n.js';
import { api } from './net.js';
import { icon } from './icons.js';
import { count, positive, runId, refRun, digest, rows, plain, trackName, trackPlace, mediaKind } from './hyperlink-core.js';
import { text, note, heading, button, badge, group, label, progress, feedback, date, numberField, trackInput, projectCopyButton,
  opName, statusText } from './hyperlink-controls.js';
import { artifactBlob, masterBlob, maxArtifactBytes, saveBlob } from './hyperlink-files.js';
import { conclusions, mountFindings, whose } from './hyperlink-findings.js';
import { aboutLine, entryNote, nameLine } from './hyperlink-rename.js';
import { extensionOf, workFile, workTitle } from './work-names.js';
import { againDraft, canRepeat, causeText } from './work-causes.js';

const kinds=['audio','video','image','text','model','data'];
const shown={audio:48e6,video:maxArtifactBytes,image:40e6,text:4e6};
export { plain };

// What ships with the workbench is called by the page. Anything else by its own name, in English too when it gives one.
export const moduleName=m=>(m?.source!=='declared' || m.bundled===true) && hasTranslation('hl.module.'+m?.id)?text('module.'+m.id):plain(ownName(m)) || plain(m?.id) || text('task');
export function kindOf(row) {
  if (kinds.includes(row?.kind)) return row.kind;
  const type=mediaKind(row?.type);
  return type==='subtitle' || type==='transcript'?'text':['motion','animation'].includes(type)?'model':kinds.includes(type)?type:'data';
}
export const lasts=ms=>ms<60000?(ms/1000).toFixed(ms<10000?2:1)+' s':Math.floor(ms/60000)+':'+String(Math.round(ms%60000/1000)).padStart(2,'0');
export const validFile=row=>runId(row?.run) && refRun(row.ref)===row.run && digest(row.sha256) && ['done','partial'].includes(row.state);

// Called by the name of the work or of the file. Without one it is called by its kind, and by its place when one job made several.
const titleOf=row=>{ const at=Number(/:(\d{1,3})$/.exec(row.ref || '')?.[1] || 0); return workTitle(row.work) || plain(row.name) || text('kind.'+kindOf(row))+(at?' '+(at+1):''); };
export const sizeOf=row=>[positive(row.durationMs)?lasts(row.durationMs):positive(row.frames) && positive(row.fps)?lasts(row.frames/row.fps*1000):'',
  positive(row.width) && positive(row.height)?row.width+' × '+row.height:'',positive(row.bytes)?fmtBytes(row.bytes):''].filter(Boolean).join(' · ');
const failedChecks=row=>rows(row.checks,24).filter(c=>['failed','invalid'].includes(c?.status)).map(c=>({code:plain(c.name),status:'failed',text:plain(c.reason,300) || text('checkFailed',{name:plain(c.name)})}));
const failedOf=row=>failedChecks(row).map(c=>c.text);
// What was found: the list of the component, or for one without a list the checks that failed. `media` is a player, or one
// that is still on its way. Its clock is the clock of the file.
function told(host,row,{media,draft,most,label}={}) {
  const list=conclusions(row,failedChecks(row)), wrong=list?[]:failedOf(row), byFrame=positive(row.fps) && positive(row.frames);
  if (list) mountFindings(host,list,{draft,ref:row.ref,most,label,named:whose(row),timed:!byFrame,jump:media && ['audio','video'].includes(kindOf(row)) && (async (first,last,at)=>{
    const player=await media;
    if (player?.isConnected) player.currentTime=byFrame?at/row.fps:at/1000;
  })});
  if (wrong.length) { const lines=el('ul','hl-problems'); wrong.forEach(w=>lines.append(el('li','',w))); host.append(lines); }
}

// ---- state: waiting with a place in line, running with its stage, stopped with the reason ----------------------------

export const isPending=row=>['submitting','running','queued','cancelling'].includes(row?.state);
// Components say in their own words what they are at. The usual ones are told in the language of the page.
const stageWords={generating:/^(?:text encoding|diffusion|generating|solving|rebuilding|retargeting|baking|preparing)\b/i,loading:/^(?:loading|reading)\b/i,checking:/^(?:checking|measuring|finalizing|publishing)\b/i,exporting:/^exporting\b/i,rendering:/^rendering\b/i};
export function stateLine(row) {
  if (!isPending(row)) return statusText(row?.state);
  const ahead=row.queue?.ahead, stage=plain(row.stage,40);
  if (row.state==='cancelling') return text('run.stopping');
  if (stage==='queued' || row.state==='queued' || row.queue) return count(ahead)?ahead?text('run.ahead',{n:ahead}):text('run.next'):text('run.waiting');
  const word=['starting','loading','generating','analyzing','rendering','exporting','checking'].includes(stage)?stage:Object.keys(stageWords).find(key=>stageWords[key].test(stage)), known=word?text('run.stage.'+word):stage;
  const part=Number.isFinite(row.progress) && row.progress>=0 && row.progress<=1?Math.round(row.progress*100)+'%':'';
  return [text('run.working'),known,part].filter(Boolean).join(' · ');
}
export function stateBox(row,{draft,tool}={}) {
  const box=el('div','hl-run');
  box.dataset.state=row.state;
  const line=el('strong','',stateLine(row));
  line.setAttribute('role','status');
  box.append(line);
  if (isPending(row)) {
    const bar=el('div','hl-meter'), known=Number.isFinite(row.progress) && row.progress>=0 && row.progress<=1;
    bar.setAttribute('role','progressbar');
    bar.setAttribute('aria-label',line.textContent);
    if (known) { bar.setAttribute('aria-valuenow',String(Math.round(row.progress*100))); bar.style.setProperty('--hl-part',(row.progress*100)+'%'); }
    bar.classList.toggle('hl-unknown',!known);
    box.append(bar,note(text('run.leave')));
  } else {
    const reason=['failed','unknown'].includes(row.state)?causeText(row):failedOf(row)[0];
    if (reason) box.append(note(reason));
  }
  const job=plain(row.jobId,64);
  if (draft && job && (isPending(row) || ['failed','cancelled','unknown','invalid'].includes(row.state))) {
    const key=isPending(row)?'run.askContinue':'run.askWhy';
    if (canRepeat(row)) {
      const again=button(text('making.again'),()=>draft(againDraft(row,workTitle(row.work) || opName(row))),'primary');
      again.dataset.draft='again';
      box.append(again);
    }
    const ask=button(text(key),()=>draft(text(key+'Draft',{job,tool:plain(tool) || 'status'})),isPending(row) || canRepeat(row)?'mini':'primary');
    ask.dataset.draft='run';
    box.append(ask);
  }
  return box;
}

// ---- look at and listen to a file --------------------------------------------------------------------------------------

export const shortSound=row=>kindOf(row)==='audio' && row.durationMs>0 && row.durationMs<=15000 && row.bytes>0 && row.bytes<=1e6;
export async function audioPeaks(blob,signal,n) {
  const decoded=await new OfflineAudioContext(1,1,16000).decodeAudioData(await blob.arrayBuffer());
  if (signal.aborted) return null;
  const data=decoded.getChannelData(0), peaks=new Float32Array(Math.min(n,data.length));
  let most=.05;
  for (let i=0;i<peaks.length;i++) {
    const end=Math.floor((i+1)*data.length/peaks.length);
    for (let k=Math.floor(i*data.length/peaks.length);k<end;k+=2) peaks[i]=Math.max(peaks[i],Math.abs(data[k]));
    most=Math.max(most,peaks[i]);
  }
  for (let i=0;i<peaks.length;i++) peaks[i]/=most;
  return peaks;
}

export function audioPlayer(blob,row,signal) {
  const box=el('div','hl-audio'), sound=el('audio'), wave=el('canvas','hl-wave'), area=el('div','hl-wave-box'), at=el('input'), clock=el('span','hl-position'), url=URL.createObjectURL(blob);
  sound.preload='metadata';
  sound.src=url;
  sound.hidden=true;
  const play=el('button','ms-button ms-play');
  play.type='button';
  play.onclick=()=>{ if (sound.paused) sound.play().catch(()=>{}); else sound.pause(); };
  Object.assign(at,{type:'range',min:'0',max:'0',step:'0.01',value:'0'});
  at.setAttribute('aria-label',text('file.position'));
  wave.setAttribute('aria-hidden','true');
  area.append(wave,at);
  box.append(play,area,clock,sound);
  signal.addEventListener('abort',()=>{ sound.pause(); sound.removeAttribute('src'); sound.load(); URL.revokeObjectURL(url); },{once:true});
  let peaks=null, loop=0;
  const segments=rows(row.timeline?.segments,400).filter(s=>count(s?.startMs) && positive(s.endMs)), whole=()=>Number.isFinite(sound.duration)?sound.duration:0;
  const paint=()=>{
    const w=wave.clientWidth, h=wave.clientHeight, dense=Math.min(2,devicePixelRatio || 1), length=whole();
    clock.textContent=lasts(sound.currentTime*1000)+' / '+lasts(length*1000);
    at.max=String(length);
    at.value=String(sound.currentTime);
    at.setAttribute('aria-valuetext',clock.textContent);
    if (!w || !peaks) return;
    wave.width=w*dense; wave.height=h*dense;
    const c=wave.getContext('2d'), css=getComputedStyle(wave), done=length?sound.currentTime/length*w:0, step=3;
    c.scale(dense,dense);
    if (length) for (const s of segments) { c.fillStyle=css.getPropertyValue('--hl-segment'); c.fillRect(s.startMs/1000/length*w,h-3,(s.endMs-s.startMs)/1000/length*w-1,3); }
    for (let x=0;x<w;x+=step) {
      const from=Math.floor(x/w*peaks.length), to=Math.max(from+1,Math.floor((x+step)/w*peaks.length));
      let top=0;
      for (let i=from;i<to;i++) top=Math.max(top,peaks[i] || 0);
      const tall=Math.max(2,top*(h-12));
      c.fillStyle=css.getPropertyValue(x<done?'--hl-played':'--hl-unplayed');
      c.fillRect(x,(h-6-tall)/2,step-1,tall);
    }
  };
  const run=()=>{ paint(); if (!sound.paused && !signal.aborted) loop=requestAnimationFrame(run); };
  const face=()=>{ const on=!sound.paused; play.replaceChildren(icon(on?'pause':'play',18)); play.setAttribute('aria-label',text(on?'stage.pause':'stage.play')+' · '+titleOf(row)); };
  sound.addEventListener('play',()=>{ face(); run(); });
  sound.addEventListener('pause',()=>{ face(); cancelAnimationFrame(loop); paint(); });
  sound.addEventListener('loadedmetadata',paint);
  sound.addEventListener('seeked',paint);
  at.oninput=()=>{ sound.currentTime=Number(at.value); paint(); };
  const watch=new ResizeObserver(paint);
  watch.observe(wave);
  signal.addEventListener('abort',()=>{ watch.disconnect(); cancelAnimationFrame(loop); },{once:true});
  face();
  // The picture of the sound is an extra. A file the browser can play but not unpack keeps a plain slider.
  audioPeaks(blob,signal,1200).then(values=>{
    if (!values) return;
    peaks=values;
    paint();
  }).catch(()=>{ wave.hidden=true; area.classList.add('hl-plain'); });
  return {node:box,media:sound};
}

const recording=(row,info)=>info?.kind==='audio' && info.ref===row.ref && digest(info.sha256) && positive(info.bytes);
async function viewer(host,row,ctx) {
  const {sessionId,signal,current,query}=ctx, alive=()=>!signal.aborted && host.isConnected && current();
  if (row.profile==='asr' && query) {
    // A transcript is best checked by ear. Its reference leads to the sound it was made from, which has a digest of its own.
    host.replaceChildren(progress(text('file.loading')));
    const sound=await query('file',{ref:row.ref},signal).catch(()=>null);
    if (!alive()) return null;
    if (!recording(row,sound)) { host.replaceChildren(fileFace(row),note(text('file.noSound'))); return null; }
    return viewer(host,{...row,profile:'',kind:'audio',sha256:sound.sha256,bytes:sound.bytes},ctx);
  }
  const kind=kindOf(row);
  if (!(kind in shown) || row.bytes>shown[kind]) {
    host.replaceChildren(fileFace(row));
    if (row.bytes>maxArtifactBytes) host.append(note(text('file.original')));
    else if (row.bytes>shown[kind]) host.append(note(text('file.big')));
    return null;
  }
  host.replaceChildren(progress(text('file.loading')));
  try {
    const read=ctx.downloadOnly?AbortSignal.any([signal,AbortSignal.timeout(30000)]):signal;
    const blob=await artifactBlob(sessionId,row,read,kind==='text'?'master':kind);
    if (!alive()) return null;
    if (kind==='text') {
      const words=(await blob.text()).replace(/^\uFEFF/,''), cut=words.length>40000, view=el('pre','hl-text',words.slice(0,40000));
      view.tabIndex=0;
      view.setAttribute('aria-label',titleOf(row));
      if (!alive()) return null;
      host.replaceChildren(view);
      if (cut) host.append(note(text('file.cut')));
      return null;
    }
    if (kind==='audio') { const made=audioPlayer(blob,row,signal); host.replaceChildren(made.node); return made.media; }
    const url=URL.createObjectURL(blob);
    signal.addEventListener('abort',()=>URL.revokeObjectURL(url),{once:true});
    const view=el(kind==='image'?'img':'video','hl-picture');
    if (kind==='image') view.alt=titleOf(row);
    else {
      Object.assign(view,{controls:true,playsInline:true,preload:'metadata'});
      view.setAttribute('aria-label',titleOf(row));
      signal.addEventListener('abort',()=>{ view.pause(); view.removeAttribute('src'); view.load(); },{once:true});
    }
    view.onerror=()=>{ if (alive()) host.replaceChildren(fileFace(row),note(text('file.cannotShow'))); };
    view.src=url;
    host.replaceChildren(view);
    return kind==='video'?view:null;
  } catch (e) {
    if (!alive()) return null;
    host.replaceChildren();
    if (e?.detail?.code) feedback(host,e.detail); else host.append(note(text('file.failed')));
    host.append(button(text('retry'),()=>viewer(host,row,ctx)));
    return null;
  }
}
function fileFace(row) {
  const face=el('div','hl-file');
  face.append(el('strong','',titleOf(row)),note([plain(row.type),sizeOf(row)].filter(Boolean).join(' · ')));
  return face;
}

// ---- save, show in the folder, hand to the agent --------------------------------------------------------------------------

export function fileActions(row,{sessionId,signal,current,query,draft,taken,downloadOnly}) {
  const box=el('div','hl-stack'), tools=el('div','hl-tools'), status=el('div','hl-stack');
  status.setAttribute('role','status');
  const alive=()=>!signal.aborted && box.isConnected && current();
  const asr=row.profile==='asr', save=button(text(asr?'file.saveRecording':'file.save'),async()=>{
    save.disabled=true;
    status.replaceChildren(progress(text('file.checking')));
    try {
      const info=await query('file',{ref:row.ref},signal).catch(()=>null);
      if (asr && !recording(row,info)) { if (alive()) status.replaceChildren(note(text('file.noSound'))); return; }
      const read=downloadOnly?AbortSignal.any([signal,AbortSignal.timeout(60000)]):signal;
      const blob=await masterBlob(sessionId,asr?info:row,read);
      if (!alive()) return;
      const own=plain(info?.name,120).replace(/[\\/:*?"<>|]+/g,'_'), fallback='Ruyi-'+row.run.slice(0,8);
      const ext=extensionOf(own), base=ext?own.slice(0,-ext.length-1):own;
      const name=workTitle(row.work)?workFile(row.work,ext,fallback):row.work?.edition?workFile({...row.work,name:base},ext,fallback):own || fallback;
      saveBlob(blob,name);
      taken?.(name);
      status.replaceChildren(note(text('file.saved',{name})));
    } catch (e) {
      if (!alive()) return;
      status.replaceChildren();
      if (e?.detail?.code) feedback(status,e.detail); else { const failed=note(text('file.failed')); failed.setAttribute('role','alert'); status.append(failed); }
    } finally { save.disabled=false; }
  },'primary');
  save.dataset.download='file';
  if (row.bytes>maxArtifactBytes) save.disabled=true;
  if (downloadOnly) { tools.append(save); box.append(tools,status); return box; }
  const where=button(text('file.where'),async()=>{
    where.disabled=true;
    try {
      const info=await query('file',{ref:row.ref},signal);
      if (!alive()) return;
      const path=typeof info.path==='string'?info.path:'';
      const opened=path && await api('/api/file/reveal',{method:'POST',body:JSON.stringify({sessionId,path,mode:'select'})}).catch(()=>null);
      if (alive()) status.replaceChildren(note(opened?.ok?text('file.opened'):path || text('file.failed')));
    } catch (e) { if (alive()) feedback(status,e.detail || e); }
    finally { where.disabled=false; }
  });
  where.dataset.go='folder';
  const use=button(text('file.use'),()=>draft(text('file.useDraft',{ref:row.ref})));
  use.dataset.draft='use';
  tools.append(save,where,use,projectCopyButton({kind:'ref',item:row,ref:row.ref,sha256:row.sha256},status,alive));
  box.append(tools,status);
  return box;
}

// Puts the file on a timeline: a new one, or as another layer of one that exists.
export function mountPlace(host,row,ctx) {
  const {signal,query,draft,editAllowed,openTrack}=ctx, {wrap,panel}=group('place'), form=el('form','hl-tools'), result=el('div','hl-stack');
  const name=trackInput('main'), pick=el('select'), at=numberField('place.at',0,0,86399999), known=positive(row.durationMs), lasting=numberField('mediaDuration',known?row.durationMs:3000,1,86400000);
  const go=button(text('place.save'),null,'primary'), alive=()=>!signal.aborted && panel.isConnected;
  go.type='submit';
  pick.setAttribute('aria-label',text('place.where'));
  const which=label('place.where',pick), called=label('track',name), start=label('place.at',at), long=label('mediaDuration',lasting);
  form.append(which,called,start,...(known?[]:[long]),go);
  panel.append(form,result);
  let asked=false, touched=false;
  form.addEventListener('input',()=>{ touched=true; },{once:true});
  const paint=()=>{ called.hidden=pick.value!==''; at.disabled=start.hidden=pick.value===''; result.replaceChildren(); };
  pick.onchange=paint;
  wrap.ontoggle=async()=>{
    if (asked || !wrap.open) return;
    asked=true;
    pick.replaceChildren(new Option(text('place.new'),''));
    paint();
    try {
      const data=await query('tracks',{},signal);
      if (!alive()) return;
      for (const r of rows(data.tracks,80)) if (trackName(r?.track)) pick.add(new Option(r.track,r.track));
      if (!touched && pick.options.length>1) { pick.selectedIndex=1; paint(); }
    } catch { /* a new timeline can still be made */ }
  };
  form.onsubmit=async e=>{
    e.preventDefault();
    if (go.disabled) return;
    touched=true;
    const creating=!pick.value, track=pick.value || name.value.trim(), atMs=creating?0:at.valueAsNumber, lane=['audio','video'].includes(kindOf(row))?kindOf(row):'media', outMs=lasting.valueAsNumber;
    if (!trackName(track)) { result.replaceChildren(progress(text('trackHint'))); return; }
    if (!count(atMs) || !positive(outMs)) { result.replaceChildren(progress(text('windowError'))); return; }
    go.disabled=true;
    result.replaceChildren(progress());
    try {
      const head=await query('selected',{track},signal);
      if (!alive()) return;
      if (creating && head.revision!==0) { result.replaceChildren(progress(text('place.taken',{track}))); name.select(); return; }
      if (!creating && !head.revision) { result.replaceChildren(note(text('stale'))); return; }
      const args=trackPlace(row,track,head,{atMs,lane,...(known?{}:{outMs})});
      if (!args) { result.replaceChildren(note(text('stale'))); return; }
      if (!editAllowed || head.editAllowed===false) {
        result.replaceChildren(note(text('editNeeded')),button(text('selectDraft'),()=>draft(text(creating?'place.createDraft':'place.draft',{ref:row.ref,track,atMs}))));
        return;
      }
      const saved=await query('select',args,signal);
      if (!alive()) return;
      if (saved.revision!==head.revision+1) throw Error('revision');
      result.replaceChildren(progress(text('place.done',{track})),button(text('openTrack'),()=>openTrack(track)));
    } catch (error) { if (alive()) { feedback(result,error.detail || error); result.append(note(text('checkBeforeRetry'))); } }
    finally { go.disabled=false; }
  };
  host.append(wrap);
}

// ---- the panel -----------------------------------------------------------------------------------------------------------------

function entry(row) {
  const line=el('span','hl-line'), caption=el('strong','',titleOf(row)), parts=[line];
  caption.prepend(el('span','hl-role'));
  line.append(caption,el('span','hl-id',positive(row.durationMs)?lasts(row.durationMs):''));
  const said=entryNote(row.work);
  parts.push(el('span','hl-sub'+(said?' hl-said':''),said || [date(row.updated),positive(row.bytes)?fmtBytes(row.bytes):''].filter(Boolean).join(' · ')));
  if (row.state==='partial') parts.push(badge(statusText('partial'),'warn'));
  if (failedOf(row).length || rows(row.findings,64).some(f=>f?.status==='failed')) parts.push(badge(text('file.flagged'),'warn'));
  return parts;
}

function show(pane,row,shell,{signal,editAllowed,choose}) {
  const {sessionId,query,current,draft,openTrack}=shell, module=shell.moduleOf(row.profile), pinned=shell.pinned, ctx={sessionId,signal,current,query,draft,editAllowed,openTrack};
  const head=el('div','hl-head'), summary=el('div'), actions=el('div','hl-tools hl-pinning'), error=el('div','hl-error');
  const about=aboutLine(row,ref=>choose(ref));
  summary.append(nameLine(row,titleOf,{...ctx,...shell.renaming(row)},pinned?(pinned.ref===row.ref?'A':'B')+' · ':''),...(about?[about]:[]),note([moduleName(module),sizeOf(row),date(row.updated)].filter(Boolean).join(' · ')));
  const pin=button(text(pinned?'unpin':'pin'),()=>{
    if (signal.aborted) return;
    shell.pinned=pinned?null:{ref:row.ref,sha256:row.sha256,label:titleOf(row)};
    choose(row.ref);
  });
  if (pinned && pinned.ref!==row.ref) {
    const compare=button(text('compare'),async()=>{
      compare.disabled=true;
      try {
        const {candidates}=await query('compare',{ref:pinned.ref,otherRef:row.ref},signal);
        if (signal.aborted || pinned!==shell.pinned) return;
        const [a,b]=rows(candidates,2);
        if (!validFile(a) || !validFile(b) || a.ref!==pinned.ref || a.sha256!==pinned.sha256 || b.ref!==row.ref || b.sha256!==row.sha256) throw Object.assign(new Error('stale'),{detail:{code:'rlink.stale'}});
        const child=shell.newDetail();
        pane.replaceChildren();
        showPair(pane,a,b,{...ctx,signal:child,choose});
      } catch (e) { if (!signal.aborted) feedback(error,e.detail || e); }
      finally { compare.disabled=false; }
    },'primary');
    actions.append(compare);
  }
  actions.append(pin);
  head.append(summary,actions);
  pane.append(head,error);
  if (pinned?.ref===row.ref) pane.append(note(text('pinned')));
  const media=el('section','hl-media'), notes=el('div');
  pane.append(notes,media);
  told(notes,row,{media:viewer(media,row,ctx),draft});
  pane.append(fileActions(row,{...ctx,taken:shell.taken}));
  if (module?.timeline!==false) mountPlace(pane,row,ctx);
  const records=el('div','hl-tools');
  records.append(button(text('inspectTask'),()=>shell.record(row.run)));
  pane.append(records);
}

function showPair(pane,a,b,ctx) {
  const pair=el('div','hl-pair-files'), players=[];
  for (const [role,row] of [['A',a],['B',b]]) {
    const side=el('section','hl-media'), stage=el('div');
    let ready=()=>{};
    const use=button(text('useTake',{role,name:titleOf(row)}),()=>ctx.choose(row.ref));
    use.dataset.choice=role;
    side.append(el('strong','',role+' · '+titleOf(row)),note([sizeOf(row),date(row.updated)].filter(Boolean).join(' · ')),stage,use);
    if (conclusions(row)) told(side,row,{media:new Promise(done=>{ ready=done; }),most:3});
    pair.append(side);
    // One sound at a time, and B goes on where A was: that is how two takes are told apart by ear.
    viewer(stage,row,ctx).then(media=>{
      ready(media);
      if (!media) return;
      players.push(media);
      media.addEventListener('play',()=>{ for (const other of players) if (other!==media && !other.paused) { other.pause(); if (other.currentTime<media.duration) media.currentTime=other.currentTime; } });
    });
  }
  pane.append(heading(text('compare')),pair);
}

// The record of any job: where it stands, what it made, what a check found.
export function showReceipt(pane,r,shell) {
  const module=shell.moduleOf(r.profile), {signal,sessionId,current,query,draft}=shell;
  if (r.state!=='done') pane.append(stateBox(r,{draft,tool:module?.statusTool}));
  if (r.state!=='failed') told(pane,r);
  const files=rows(r.artifacts,128).filter(a=>refRun(a?.ref)===r.run && digest(a.sha256) && ['done','partial'].includes(r.state)).map(a=>({...a,run:r.run,state:r.state,profile:r.profile,updated:r.updated,
    ...(a.role==='master' && !a.startMs?{timeline:r.timeline}:{})}));
  if (!files.length) return;
  const main=files.find(f=>f.role==='master') || files[0], media=el('section','hl-media');
  pane.append(media);
  viewer(media,main,{sessionId,signal,current,query});
  if (main.role==='master') pane.append(button(text('file.openShelf'),()=>shell.openFile(r.profile,main.ref,r.run),'primary'));
  const others=files.filter(f=>f!==main);
  if (others.length) {
    const {wrap,panel}=group('file.others');
    wrap.firstChild.append(' · '+others.length);
    for (const file of others.slice(0,60)) {
      const line=el('div','hl-line'), stage=el('div');
      const open=button(text('file.show'),()=>{ open.hidden=true; viewer(stage,file,{sessionId,signal,current,query}); });
      line.append(fileFace(file),open);
      panel.append(line,stage);
    }
    pane.append(wrap);
  }
}

function search(host,filters,apply,run) {
  const form=el('form','hl-search hl-tools'), size=el('span','hl-sub');
  form.setAttribute('role','search');
  size.setAttribute('role','status');
  if (run) form.append(button(text('clear'),()=>apply({})),badge(text('jobClips',{run:run.slice(0,8)})),size);
  else {
    const input=el('input'), go=button(text('search'));
    input.type='search';
    input.maxLength=128;
    input.value=filters.query || '';
    input.placeholder=text('file.search');
    input.setAttribute('aria-label',text('file.search'));
    go.type='submit';
    form.append(input,go);
    if (filters.query) { const clear=button(text('clearSearch'),()=>apply({})); clear.dataset.clear=''; form.append(clear); }
    form.append(size);
    form.onsubmit=e=>{ e.preventDefault(); apply(input.value.trim()?{query:input.value.trim().slice(0,128)}:{}); };
  }
  host.append(form);
  return total=>{ size.textContent=text('resultCount',{n:total}); };
}

// A small picture for the list: pictures show themselves, other files show what kind they are.
async function picture(row,sessionId,signal) {
  if (kindOf(row)!=='image' || !(row.bytes<12e6)) return null;
  const bitmap=await createImageBitmap(await artifactBlob(sessionId,row,signal,'image')), scale=Math.min(1,192/bitmap.width,144/bitmap.height), small=el('canvas');
  small.width=Math.max(1,Math.round(bitmap.width*scale));
  small.height=Math.max(1,Math.round(bitmap.height*scale));
  small.getContext('2d').drawImage(bitmap,0,0,small.width,small.height);
  bitmap.close();
  return small.toDataURL('image/jpeg',.8);
}

export const panel={valid:validFile,preferred:list=>list[0],search,entry,show,record:showReceipt,labels() {},picture,kindOf,opName,statusText,viewer};

// A result inside the conversation: the same viewer, only when it is asked for.
export function mountResult(host,link,{sessionId,current}) {
  const signal=new AbortController().signal, main=rows(link.artifacts,128).find(a=>a?.role==='master') || rows(link.artifacts,1)[0];
  if (!main || refRun(main.ref)!==link.run || !digest(main.sha256) || !(kindOf(main) in shown)) return false;
  const box=el('div','hl-inline');
  host.append(box);
  const row={...main,run:link.run,state:link.state,profile:link.profile,timeline:link.timeline};
  const load=()=>viewer(box,row,{sessionId,signal,current});
  if (['audio','image'].includes(kindOf(main)) && !(main.bytes>12e6)) load();
  else box.append(button(text('file.show'),load));
  return true;
}
