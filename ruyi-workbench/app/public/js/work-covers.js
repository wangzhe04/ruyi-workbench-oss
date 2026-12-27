// The small pictures of works that the workbench keeps (src/04jub). The page draws one and hands it over. From then on it is
// there at once, also after a restart and without the engine that made the work.
import { api } from './net.js';

// Goes up when the page draws covers in another way: an older one is shown until the new one is drawn.
const style=1, most=300, kept=new Map();
export const coverFace=()=>document.documentElement.dataset.theme==='light'?'light':'dark';
const keyOf=item=>item.sha256+'/'+coverFace();
// Only a picture that the workbench hands out as a PNG gets into the page.
const image=cover=>typeof cover?.image==='string' && /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(cover.image)?cover.image:'';
export function heardCover(item,cover) {
  if (!item?.sha256 || !image(cover)) return;
  kept.delete(keyOf(item));
  kept.set(keyOf(item),{image:cover.image,exact:cover.face===coverFace() && cover.style===style});
  if (kept.size>most) kept.delete(kept.keys().next().value);
}
// {image, exact}: exact is one of this theme and style. Any other is only better than none.
export const coverOf=item=>kept.get(keyOf(item)) || null;
export const coverRequest=()=>({face:coverFace(),style});
export async function readCovers(items,query,signal) {
  const missing=items.filter(item=>item?.ref && item.sha256 && !coverOf(item)?.exact).slice(0,24);
  if (!missing.length) return;
  const data=await query('covers',{refs:missing.map(item=>item.ref),...coverRequest()},signal).catch(()=>null);
  for (const item of missing) heardCover(item,data?.covers?.[item.ref]);
}
export function keepCover(item,url,sessionId) {
  const text=/^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(url||'')?.[1];
  if (!text || text.length>62000) return;
  heardCover(item,{image:url,face:coverFace(),style});
  void api('/api/hyperlink/project',{method:'POST',cache:'no-store',body:JSON.stringify({sessionId,action:'cover',ref:item.ref,image:text,...coverRequest()})}).catch(()=>{});
}
