// Grows the body of a figure away from the page, so opening a motion never blocks it.
import { buildBody } from './motion-stage-body.js';

self.onmessage=({data:{id,recipe}})=>{
  try {
    const mesh=buildBody(recipe);
    self.postMessage({id,mesh},Object.values(mesh).map(list=>list.buffer));
  } catch (error) { self.postMessage({id,error:String(error?.message || error)}); }
};
