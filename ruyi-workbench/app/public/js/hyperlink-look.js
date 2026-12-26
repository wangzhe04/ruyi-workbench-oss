// Shows a take the moment it is opened: in 3D when the browser can draw it, with the rendered film one click away.
// Two takes play side by side on one clock. When 3D is not possible the film section stands in its place.
import { el } from './util.js';
import { count, positive, rows } from './hyperlink-core.js';
import { markers, checkedAnalysis, issueRange, sceneEvidence, viewerOf, castOf } from './hyperlink-model.js';
import { text, note, button, progress } from './hyperlink-controls.js';
import { artifactBlob, masterBlob, maxArtifactBytes } from './hyperlink-files.js';
import { parseView, parseMotion, limits } from './motion-stage-data.js';

// Opened takes stay readable while the page lives, so going back and forth between candidates is instant. Several viewers can
// wait for the same file. Each one leaves on its own, and only when the last one has left is the reading given up.
const opened=new Map();
export function remember(key,load,signal) {
  let entry=opened.get(key);
  if (entry) opened.delete(key);
  else {
    const life=new AbortController(), fresh=entry={life,users:0,done:false,job:load(life.signal)};
    fresh.job.then(()=>{ fresh.done=true; },()=>{ if (opened.get(key)===fresh) opened.delete(key); });
  }
  opened.set(key,entry);
  if (opened.size>6) opened.delete(opened.keys().next().value);
  const mine=entry;
  mine.users++;
  return new Promise((resolve,reject)=>{
    const leave=()=>{
      signal?.removeEventListener('abort',gone);
      // The next view often opens in the same moment as this one closes.
      if (!--mine.users && !mine.done) setTimeout(()=>{
        if (mine.users || mine.done) return;
        if (opened.get(key)===mine) opened.delete(key);
        mine.life.abort();
      },0);
    };
    const gone=()=>{ leave(); reject(signal.reason); };
    if (signal?.aborted) { gone(); return; }
    signal?.addEventListener('abort',gone,{once:true});
    mine.job.then(scene=>{ if (signal?.aborted) return; leave(); resolve(scene); },error=>{ if (signal?.aborted) return; leave(); reject(error); });
  });
}

async function readScene(item,sessionId,signal) {
  const v=viewerOf(item);
  if (v && v.bytes<=limits.bytes) {
    try {
      const scene=parseView(await (await artifactBlob(sessionId,v,signal,'view')).text());
      // One character is the take that is open: the first one, or in a scene the one with its number. The others are other takes.
      const own=(scene.characters[v.index-1] || {sourceSha256:'none'}).sourceSha256;
      if ((!own || own===item.sha256) && scene.sourceFrames===item.frames) return scene;
    } catch (error) { if (signal.aborted) throw error; } // the motion file itself still shows the figure
  }
  if (item.bytes>maxArtifactBytes) throw Error('size');
  const scene=await parseMotion(await (await masterBlob(sessionId,item,signal)).arrayBuffer(),{fps:positive(item.fps)?item.fps:30,sha256:item.sha256});
  if (positive(item.frames) && scene.frames!==item.frames || positive(item.joints) && scene.characters[0].count!==item.joints) throw Error('other motion');
  return scene;
}
// Everybody of a scene is in one file, so going from one performer to the next reads nothing.
const keyOf=item=>{ const v=viewerOf(item); return castOf(item) && v?v.sha256:item.sha256+'/'+(v?.sha256 || ''); };
// One performer alone, for a timeline that has the others on layers of their own. The things of a scene come with one of them.
export function onlyPerformer(scene,item,things=true) {
  const cast=castOf(item);
  if (!cast || scene.characters.length<2) return scene;
  return {...scene,characters:[scene.characters[cast.index-1]].filter(Boolean),objects:things?scene.objects:[],marks:scene.marks.filter(m=>m.character===null || m.character===cast.index-1)};
}
export function sceneOf(item,sessionId,signal) {
  return remember(keyOf(item),shared=>readScene(item,sessionId,shared),signal);
}

// Places of a take its own receipt points at: joins, and what a check found too large.
export function stageMarks(item) {
  const list=markers(item).map(s=>({frame:s.start,end:s.end,kind:'seam',label:text('stage.mark.seam')}));
  const report=checkedAnalysis(item)?.report;
  for (const issue of rows(report?.issues,12)) {
    const range=issueRange(issue,report);
    if (range && typeof issue.metric==='string' && /^[a-zA-Z]{1,60}$/.test(issue.metric)) list.push({frame:range.start,end:range.end,kind:'warning',label:text(issue.metric)});
  }
  for (const source of [item.scene,report?.scene]) for (const {row,peaks} of sceneEvidence(source,0,item.frames) || []) {
    if (row.status!=='failed') continue;
    const peak=peaks.find(p=>count(p.frame));
    if (peak) list.push({frame:peak.frame,end:peak.frame+1,kind:'warning',label:text('joint.'+row.joint)+' · '+text('scene.'+peak.key)});
  }
  return list.filter((m,i)=>list.findIndex(o=>o.frame===m.frame && o.label===m.label)===i);
}

// entries: one or two of {item,label}. ctx.film is the section with the rendered film, ctx.hasFilm whether it holds one.
export function mountLook(host,entries,ctx) {
  const {sessionId,signal,current,film}=ctx;
  const root=el('section','hl-look'), tabs=ctx.tabs || el('div','ms-group hl-look-tabs'), box=el('div','hl-look-stage'), bar=el('div','hl-pickbar'), status=el('div','hl-look-status');
  const alive=()=>!signal.aborted && root.isConnected && current();
  let stage=null, wanted=null, side='stage';
  tabs.setAttribute('role','group');
  tabs.setAttribute('aria-label',text('look.how'));
  tabs.hidden=bar.hidden=true;
  if (!ctx.tabs) root.append(tabs);
  root.append(status,box,bar);
  host.append(root,film);

  const pick=(key,caption)=>{ const b=button(caption,()=>show(key),'ms-button ms-word'); b.dataset.look=key; tabs.append(b); return b; };
  const buttons=[pick('stage',text('look.stage')),pick('film',text('look.film'))];
  function show(key) {
    side=key;
    // The film is one click away: its tab also loads it.
    if (key==='film') { stage?.pause(); if (stage) film.querySelector('.hl-player > button')?.click(); }
    box.hidden=key!=='stage';
    bar.hidden=key!=='stage' || !stage || entries.length>1;
    film.hidden=key==='stage' && !!stage;
    buttons.forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.look===key)));
  }
  const words=key=>text(key+(ctx.hasFilm?'':'Alone'));
  function noStage(message,again) {
    stage=null;
    tabs.hidden=bar.hidden=box.hidden=true;
    film.hidden=false;
    status.replaceChildren();
    if (message) {
      status.append(note(message));
      if (again) status.append(button(text('retry'),open));
    }
    // Somebody was sent to a frame while the 3D view was still opening: the film goes there instead.
    if (wanted) { const [frame]=wanted; wanted=null; ctx.seekFilm?.(frame); }
  }

  // The part someone picked on the track, and what can be done with it.
  function paintBar(bounds) {
    const only=entries[0].item;
    bar.replaceChildren();
    if (!bounds) {
      if (ctx.openClip) { const drag=button(text('drag.start'),startDrag); drag.dataset.go='drag'; bar.append(drag); }
      bar.append(note(text('look.pickHint')),button(text('look.pickHere'),()=>{
        const at=stage.frame, half=Math.max(3,Math.round(only.fps*.4));
        stage.loopOver(Math.max(0,at-half),Math.min(only.frames,at+half+1));
      }));
      return;
    }
    const picked={ref:only.ref,startFrame:bounds.startFrame,endFrame:Math.min(only.frames,bounds.endFrame)};
    const one=picked.endFrame-picked.startFrame===1;
    const caption=el('strong','',text(one?'look.pickedOne':'look.picked',{start:picked.startFrame,end:picked.endFrame-1,seconds:((picked.endFrame-picked.startFrame)/only.fps).toFixed(2)}));
    caption.setAttribute('role','status');
    const change=button(text('look.askEdit'),()=>ctx.draft(text('look.editDraft',picked)),'primary');
    change.dataset.draft='edit';
    bar.append(caption,change);
    if (ctx.beginTiming) bar.append(button(text('look.timing'),()=>ctx.beginTiming({startFrame:picked.startFrame,endFrame:picked.endFrame})));
    bar.append(button(text('look.clearPick'),()=>stage.clearRange()));
  }

  // Dragging has a picture of its own. When the person leaves it, the take stands here again as it is.
  let taken=[];
  async function startDrag() {
    // Works of an earlier folder, or of a component this thread may not use, are only for looking.
    if (ctx.refusal?.()) { status.replaceChildren(note(text('drag.onlyLook'))); return; }
    const [{item,label}]=entries, frame=stage.frame, drag=await import('./motion-drag.js').catch(()=>null);
    if (!alive() || !stage) return;
    if (!drag) { status.replaceChildren(note(text('drag.unavailable'))); return; }
    stage.dispose();
    stage=null;
    tabs.hidden=bar.hidden=true;
    drag.mountDrag(box,{item,label,scene:taken[0],frame,sessionId,signal,current,openClip:ctx.openClip,leave:at=>{ wanted=[at]; open(); }});
  }

  async function open() {
    status.replaceChildren();
    box.hidden=false;
    film.hidden=true;
    const wait=progress(text('look.opening'));
    wait.className='hl-look-wait';
    box.replaceChildren(wait);
    let mount, canDraw, warm;
    // The file and the drawing code come at the same time.
    const files=Promise.all(entries.map(e=>sceneOf(e.item,sessionId,signal)));
    files.catch(()=>{});
    try { [{mountStage:mount,warmStage:warm},{canDraw}]=await Promise.all([import('./motion-stage.js'),import('./motion-stage-gl.js')]); } catch { if (alive()) noStage(words('look.failed'),true); return; }
    if (!alive()) return;
    if (!canDraw()) { noStage(words('look.noDrawing')); return; }
    warm();
    let scenes;
    try { scenes=taken=await files; } catch { if (alive()) noStage(words('look.failed'),true); return; }
    if (!alive()) return;
    try {
      stage=mount(box,{takes:entries.map((e,i)=>({scene:scenes[i],label:e.label})),marks:ctx.marks || [],signal,label:entries.map(e=>e.label).join(' / '),
        onFrame:frame=>ctx.onFrame?.(frame),onRange:bounds=>{ if (entries.length===1) { paintBar(bounds); ctx.onRange?.(bounds); } }});
    } catch { stage=null; }
    if (!stage) { noStage(words('look.noDrawing')); return; }
    tabs.hidden=false;
    buttons[1].classList.toggle('hl-quiet',!ctx.hasFilm);
    if (entries.length===1) paintBar(null);
    show('stage');
    if (wanted) { const [start,end]=wanted; wanted=null; seek(start,end); }
    ctx.onReady?.(stage);
  }

  function seek(frame,end) {
    if (!count(frame)) return false;
    if (!stage) { if (!box.hidden) { wanted=[frame,end]; return true; } return false; }
    if (side!=='stage') show('stage');
    // Whoever sends somebody here knows the frames already. They are shown as they came, a viewer file may hold only every second one.
    if (entries.length===1) {
      const chosen=count(end) && end>frame;
      if (chosen && end-frame>1) stage.loopOver(frame,end,true); else stage.clearRange(true);
      paintBar(chosen?{startFrame:frame,endFrame:end}:null);
    }
    return stage.seek(frame);
  }
  open();
  return {root,seek,show,get stage() { return stage; }};
}

// ---- small pictures for the list ---------------------------------------------------------------------------------
const pictures=new Map();
let painter=null, resting=0;
// The little renderer goes away soon after the last list that needed it.
export function restPictures(after=1500) {
  const mine=painter;
  clearTimeout(resting);
  if (mine) resting=setTimeout(()=>{ if (painter===mine) painter=null; mine.then(p=>p?.dispose(),()=>{}); },after);
}
async function draw(scene) {
  painter ??= import('./motion-stage-poster.js').then(m=>m.createPoster());
  const poster=await painter;
  if (!poster) return null;
  clearTimeout(resting);
  try { return await poster.draw(scene); } finally { restPictures(20000); }
}
// One picture of a take, or null when it cannot be drawn cheaply.
export async function takePicture(item,sessionId,signal) {
  const key=keyOf(item);
  if (pictures.has(key)) return pictures.get(key);
  const size=viewerOf(item)?.bytes || item.bytes;
  if (!(size>20000 && size<6e6)) return null;
  // A take that is open anyway is drawn from what was read. The others do not push it out.
  const picture=await draw(await (opened.has(key)?sceneOf(item,sessionId,signal):readScene(item,sessionId,signal)));
  if (picture) { pictures.set(key,picture); if (pictures.size>200) pictures.delete(pictures.keys().next().value); }
  return picture;
}
