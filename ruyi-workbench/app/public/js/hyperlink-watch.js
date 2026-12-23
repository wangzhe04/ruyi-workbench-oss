// Watch a timeline as it is: the figures of its motion layers in 3D, with the sound layers running on the same clock.
import { el } from './util.js';
import { count, positive, refRun, digest, rows, mediaKind } from './hyperlink-core.js';
import { text, note, button, progress } from './hyperlink-controls.js';
import { artifactBlob } from './hyperlink-files.js';
import { sceneOf, onlyPerformer } from './hyperlink-look.js';
import { castOf } from './hyperlink-model.js';
import { combine, limits } from './motion-stage-data.js';

const most={motions:32,sounds:24};
const usable=l=>refRun(l?.ref) && digest(l.sha256) && count(l.atMs) && positive(l.endMs) && l.endMs>l.atMs;

// Keeps the sounds at the moment the picture shows. Small gaps are left alone: correcting them would be heard.
function follow(sounds) {
  return ({seconds,playing,speed})=>{
    for (const {audio,layer} of sounds) {
      const ms=seconds*1000, at=(ms-layer.atMs+(layer.inMs || 0))/1000, inside=ms>=layer.atMs && ms<layer.endMs;
      if (!playing || !inside) { if (!audio.paused) audio.pause(); continue; }
      if (audio.playbackRate!==speed) audio.playbackRate=Math.min(4,Math.max(.25,speed));
      if (audio.paused) { audio.currentTime=at; audio.play().catch(()=>{}); }
      else if (Math.abs(audio.currentTime-at)>.12) audio.currentTime=at;
    }
  };
}

export const canWatch=data=>rows(data?.tracks,48).some(l=>l?.type==='motion.clip' && usable(l));
// `again` starts it once more after a file could not be read.
export async function mountWatch(host,data,{sessionId,signal,current,query,again}) {
  const alive=()=>!signal.aborted && host.isConnected && current(), seconds=data.durationMs/1000;
  // A long timeline is sampled more coarsely. The player mixes the poses between two samples.
  const fps=[30,15,10].find(n=>Math.round(seconds*n)<=limits.frames) || 10;
  // Rounded like the ends of the layers: a frame more would be empty and flash whenever the player starts over.
  const frames=Math.min(limits.frames,Math.max(1,Math.round(seconds*fps)));
  const wait=progress(text('look.opening'));
  wait.className='hl-look-wait';
  host.replaceChildren(wait);
  const status=el('div','hl-look-status'), urls=[];
  signal.addEventListener('abort',()=>urls.forEach(url=>URL.revokeObjectURL(url)),{once:true});
  try {
    const layers=rows(data.tracks,48).filter(usable).sort((a,b)=>a.atMs-b.atMs), figures=layers.filter(l=>l.type==='motion.clip'), voices=layers.filter(l=>mediaKind(l.type)==='audio');
    const motions=figures.slice(0,most.motions);
    const scenery=new Set(); // scenes whose things are on the ground already
    const [scenes,sounds,{mountStage}]=await Promise.all([
      Promise.all(motions.map(async layer=>{
        // The library row knows the viewer file, so props and key poses come along.
        const found=await query('library',{run:refRun(layer.ref),limit:40},signal).catch(()=>null), row=rows(found?.items,40).find(r=>r?.ref===layer.ref && r.sha256===layer.sha256);
        const whole=await sceneOf(row || layer,sessionId,signal), cast=castOf(row), set=cast?cast.ref+'@'+layer.atMs+'-'+(layer.inMs || 0):'';
        const scene=cast?onlyPerformer(whole,row,!scenery.has(set)):whole;
        if (cast) scenery.add(set);
        return {scene,atFrame:Math.round(layer.atMs*fps/1000),fromFrame:Math.round((layer.inMs || 0)*fps/1000),frames:Math.max(1,Math.round((layer.endMs-layer.atMs)*fps/1000))};
      })),
      Promise.all(voices.slice(0,most.sounds).map(async layer=>{
        try {
          const url=URL.createObjectURL(await artifactBlob(sessionId,layer,signal,'audio')), audio=new Audio(url);
          urls.push(url);
          audio.preload='auto';
          audio.preservesPitch=true;
          return {audio,layer};
        } catch { return null; }
      })),
      import('./motion-stage.js')
    ]);
    if (!alive()) return null;
    const ready=sounds.filter(Boolean), clock=follow(ready);
    signal.addEventListener('abort',()=>ready.forEach(({audio})=>{ audio.pause(); audio.removeAttribute('src'); audio.load(); }),{once:true});
    const marks=rows(data.events,48).filter(e=>count(e?.atMs) && typeof e.event==='string').map(e=>{ const frame=Math.round(e.atMs*fps/1000); return {frame,end:frame+1,kind:'event',label:e.event}; });
    const stage=mountStage(host,{takes:[{scene:combine(scenes,{fps,frames}),label:text('watch')}],marks,signal,onClock:clock,label:text('watch')});
    if (!stage) { host.replaceChildren(note(text('look.noDrawingAlone'))); return null; }
    // Whatever is not played is said.
    if (ready.length<sounds.length) status.append(note(text('watch.silent',{n:sounds.length-ready.length})));
    if (figures.length>motions.length) status.append(note(text('watch.someMotions',{n:motions.length,total:figures.length})));
    if (voices.length>sounds.length) status.append(note(text('watch.someSounds',{n:sounds.length,total:voices.length})));
    if (frames<Math.round(seconds*fps)) status.append(note(text('watch.short',{minutes:Math.floor(frames/fps/60)})));
    if (status.childElementCount) host.append(status);
    return stage;
  } catch {
    if (alive()) host.replaceChildren(note(text('watch.failed')),...(again?[button(text('retry'),again)]:[]));
    return null;
  }
}
