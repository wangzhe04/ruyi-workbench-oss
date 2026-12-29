// The small pictures of a list of works. Those that the workbench has kept are there at once. The others come in one after
// the other, after the opened result had its turn.
import { el } from './util.js';
import { coverOf, readCovers } from './work-covers.js';

const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
//   list, thumbOf(row) -> the place for its picture, panel (picture and rest), sessionId, query, signal, current, end (lifetime signal)
const ends=new WeakSet();
export async function fillPictures(list,{thumbOf,panel,sessionId,query,signal,current,end}) {
  if (!panel.picture) return;
  const show=(row,url)=>{
    const nodes=thumbOf(row);
    if (!url) return;
    for (const thumb of Array.isArray(nodes)?nodes:[nodes]) if (thumb?.isConnected) {
      const image=el('img');
      image.alt='';
      image.src=url;
      thumb.replaceChildren(image);
      thumb.classList.add('hl-drawn');
    }
  };
  if (panel.rest) {
    if (!ends.has(end)) end.addEventListener('abort',()=>panel.rest(),{once:true});   // once for a page that fills many times
    ends.add(end);
    await readCovers(list,query,signal);
    if (signal.aborted || !current()) return;
    for (const row of list) show(row,coverOf(row)?.image);
  }
  const missing=list.filter(row=>!panel.rest || !coverOf(row)?.exact);
  if (!missing.length) return;
  await wait(900);
  for (const row of missing) {
    if (signal.aborted || !current()) return;
    try {
      const url=await panel.picture(row,sessionId,signal);
      if (!signal.aborted) show(row,url);
    } catch { /* the entry keeps its sign, or the picture it has */ }
    await wait(30);
  }
}
