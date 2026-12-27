// The motions of one finished job inside the conversation: a small picture of each, and the 3D player on a click.
import { el } from './util.js';
import { api } from './net.js';
import { rows, count } from './hyperlink-core.js';
import { validClip, castOf, performerName } from './hyperlink-model.js';
import { text, note } from './hyperlink-controls.js';
import { clipTitle } from './hyperlink-evidence.js';
import { workTitle } from './work-names.js';
import { sceneOf, stageMarks, takePicture, restPictures } from './hyperlink-look.js';

const most=12;
// Only one player lives in the conversation at a time.
let live=null;
export async function mountMotions(host,link,{sessionId,current}) {
  const reading=new AbortController();
  const data=await api('/api/hyperlink/project',{method:'POST',cache:'no-store',signal:reading.signal,body:JSON.stringify({sessionId,action:'library',run:link.run,limit:most})}).catch(()=>null);
  const found=rows(data?.items,most).filter(validClip), scenes=new Set(), titles=new Map();
  // The performers of a scene are on one picture, so the scene is one entry with everybody's name.
  const takes=found.filter(item=>{ const cast=castOf(item); if (!cast) return true; if (scenes.has(cast.ref)) return false; scenes.add(cast.ref); return true; });
  for (const item of takes) {
    const cast=castOf(item), names=cast?found.filter(o=>castOf(o)?.ref===cast.ref).map(performerName).filter(Boolean):[];
    titles.set(item,workTitle(item.work) || (names.length>1?names.join(' · '):clipTitle(item)));
  }
  if (!takes.length || !current()) return;
  const strip=el('div','hl-strip'), box=el('div','hl-inline-stage');
  host.append(strip,box);
  if (count(data.total) && data.total>found.length) host.append(note(text('card.more',{n:data.total-found.length})));
  const close=()=>{ if (live?.box===box) live=null; };
  async function open(item,button) {
    live?.end();
    const life=new AbortController(), mine={box,end:()=>{ life.abort(); box.replaceChildren(); strip.querySelectorAll('[aria-pressed=true]').forEach(b=>b.setAttribute('aria-pressed','false')); close(); }};
    live=mine;
    button.setAttribute('aria-pressed','true');
    const wait=note(text('look.opening'));
    box.replaceChildren(wait);
    // A conversation is drawn anew now and then. The player ends with its card.
    const watch=setInterval(()=>{ if (!host.isConnected || !current()) mine.end(); },1500);
    life.signal.addEventListener('abort',()=>clearInterval(watch),{once:true});
    try {
      const [scene,{mountStage}]=await Promise.all([sceneOf(item,sessionId,life.signal),import('./motion-stage.js')]);
      if (life.signal.aborted) return;
      if (!mountStage(box,{takes:[{scene,label:titles.get(item)}],marks:stageMarks(item),signal:life.signal,label:titles.get(item)})) box.replaceChildren(note(text('look.noDrawingAlone')));
    } catch { if (!life.signal.aborted) box.replaceChildren(note(text('look.failedAlone'))); }
  }
  for (const item of takes) {
    const b=el('button','hl-strip-item'), thumb=el('span','hl-thumb');
    b.type='button';
    b.setAttribute('aria-pressed','false');
    b.setAttribute('aria-label',text('look.play',{name:titles.get(item)}));
    thumb.dataset.kind='motion';
    b.append(thumb,el('span','',titles.get(item)));
    b.onclick=()=>{ if (b.getAttribute('aria-pressed')==='true') live?.end(); else open(item,b); };
    strip.append(b);
  }
  for (const [i,item] of takes.entries()) {
    if (!host.isConnected || !current()) break;
    try {
      const url=await takePicture(item,sessionId,reading.signal), thumb=strip.children[i]?.querySelector('.hl-thumb');
      if (!url || !thumb) continue;
      const image=el('img');
      image.alt='';
      image.src=url;
      thumb.replaceChildren(image);
      thumb.classList.add('hl-drawn');
    } catch { /* the entry keeps its sign */ }
  }
  restPictures();
}
