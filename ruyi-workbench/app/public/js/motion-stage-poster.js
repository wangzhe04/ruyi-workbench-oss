// One small still of a motion for lists. It shares the figure and the renderer with the player, but has a canvas of its own.
import { openTake, createPainter, glideAt, hidden, looks } from './motion-stage-scene.js';
import { createRenderer, canDraw } from './motion-stage-gl.js';
import { bodyFor } from './motion-stage.js';
import { fitDistance, lookAt, multiply, orbitEye, perspective } from './motion-stage-math.js';

const width=192, height=144, lens=32;
export function createPoster() {
  if (!canDraw()) return null;
  const canvas=document.createElement('canvas');
  let renderer=null;
  try { renderer=createRenderer(canvas); } catch { renderer=null; }
  if (!renderer) return null;
  const painter=createPainter();
  return {
    // Resolves to a data URL. The pose is taken a little before the middle, where most takes are in full motion.
    async draw(scene) {
      const take=openTake(scene);
      await Promise.all(take.people.filter(p=>p.figure).map(async p=>{ p.mesh=await bodyFor(p.figure); }));
      if (renderer.lost) return null;
      const time=Math.round((scene.frames-1)*.42), look=looks[document.documentElement.dataset.theme==='light'?'light':'dark'];
      const pane=painter.close(painter.paint(take,time,{look,shape:'body',things:true,contacts:false,trails:new Set(),ghosts:false}));
      const middle=glideAt(take,time), wide=Math.hypot(pane.high[0]-pane.low[0],pane.high[1]-pane.low[1])/2+.12, tall=(pane.top-take.ground)/2+.06;
      const yaw=take.heading+(take.things.length && hidden(take,take.heading+.62,.3,6)>hidden(take,take.heading-.62,.3,6)+.05?-.62:.62), pitch=.16;
      const target=[(pane.low[0]+pane.high[0])/2,take.ground+tall-.03,(pane.low[1]+pane.high[1])/2];
      const eye=orbitEye({target,yaw,pitch,distance:fitDistance({tall,wide:Math.min(wide,tall*1.6)},lens,width/height,pitch)});
      const matrix=multiply(perspective(lens,width/height,.05,100),lookAt(eye,target));
      renderer.draw(width,height,[{...pane,viewport:[0,0,width,height],look,camera:{eye,matrix},lineWidth:2,
        focus:{center:[middle[0],take.ground+.6,middle[2]],radius:1.8},ground:{y:take.ground-.003,center:[target[0],target[2]],radius:6,grid:false,near:pane.near}}]);
      const still=canvas.toDataURL('image/png');
      renderer.keepOnly([]);
      return still;
    },
    dispose() { renderer.dispose(); }
  };
}
