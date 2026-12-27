// One small still of a motion for lists, its cover. It shares the figure and the renderer with the player, but has a canvas
// of its own. Which moment, which side and what stands behind it is decided in motion-stage-cover.js.
import { openTake, createPainter, looks } from './motion-stage-scene.js';
import { createRenderer, canDraw } from './motion-stage-gl.js';
import { bodyFor } from './motion-stage.js';
import { limbMesh } from './motion-stage-body.js';
import { coverPlan, coverView } from './motion-stage-cover.js';
import { lookAt, multiply, perspective } from './motion-stage-math.js';

const width=192, height=144, lens=32, pitch=.14;
const linear=hex=>[1,3,5].map(i=>(parseInt(hex.slice(i,i+2),16)/255)**2.2);
const plain=hex=>[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255);
// The figure in ink, what came before it in a pale tone, on a tile of its own: a picture drawn for one theme stays readable
// when the page changes to the other one.
const tones={light:{ink:linear('#3d4a66'),pale:plain('#8ea0c4'),limb:plain('#6a7ca6'),tile:'#f3f6fb'},dark:{ink:linear('#dfe5f2'),pale:plain('#7886a8'),limb:plain('#93a2c6'),tile:'#1c2130'}};

export function createPoster() {
  if (!canDraw()) return null;
  const canvas=document.createElement('canvas'), tile=document.createElement('canvas');
  tile.width=width; tile.height=height;
  let renderer=null;
  try { renderer=createRenderer(canvas); } catch { renderer=null; }
  if (!renderer) return null;
  const painter=createPainter(), earlier=createPainter();
  return {
    // Resolves to a data URL.
    async draw(scene) {
      const take=openTake(scene);
      await Promise.all(take.people.filter(p=>p.figure).map(async p=>{ p.mesh=await bodyFor(p.figure); }));
      if (renderer.lost) return null;
      const plan=coverPlan(take), theme=document.documentElement.dataset.theme==='light'?'light':'dark', tone=tones[theme];
      // People who share a scene keep their own colours, to be told apart.
      if (!take.crowd) for (const p of take.people) p.suit=[tone.ink,tone.ink];
      const look={...looks[theme],suit:1,glove:take.crowd?looks[theme].glove:tone.ink,shoe:take.crowd?looks[theme].shoe:tone.ink,
        face:take.crowd?looks[theme].face:tone.ink,floor:[0,0,0,0],line:[0,0,0,0]};
      const shown={look,shape:'body',things:true,contacts:false,trails:new Set(),ghosts:false};
      const pane=painter.paint(take,plan.frame,shown);
      for (const figure of pane.figures) { figure.bones=figure.bones.slice(); figure.colors.sides=0; }
      const behind=({frame,strength,who},limb=null)=>{
        const extra=earlier.paint(take,frame,{...shown,things:false});
        for (const figure of extra.figures.filter(f=>who.some(i=>take.people[i].bones===f.bones))) {
          pane.figures.push({...figure,mesh:limb?limbMesh(figure.mesh,limb):figure.mesh,bones:figure.bones.slice(),ghost:strength,tint:limb?tone.limb:tone.pale});
        }
        earlier.close(extra);
      };
      for (const past of plan.earlier) behind(past);
      for (const past of plan.after?.frames || []) behind(past,plan.after.whole?null:plan.after.limb);
      painter.close(pane);

      const {eye,target,middle,size}=coverView(take,plan,{lens,aspect:width/height,pitch});
      const matrix=multiply(perspective(lens,width/height,.05,100),lookAt(eye,target));
      renderer.draw(width,height,[{...pane,viewport:[0,0,width,height],look,camera:{eye,matrix},lineWidth:2,
        focus:{center:[middle[0],middle[1]+.6,middle[2]],radius:1.8*Math.max(1,size)},ground:{y:take.ground-.003,center:[target[0],target[2]],radius:6,grid:false,near:pane.near}}]);
      const still=tile.getContext('2d');
      still.fillStyle=tone.tile;
      still.fillRect(0,0,width,height);
      still.drawImage(canvas,0,0,width,height);
      const url=tile.toDataURL('image/png');
      renderer.keepOnly([]);
      return url;
    },
    dispose() { renderer.dispose(); }
  };
}
