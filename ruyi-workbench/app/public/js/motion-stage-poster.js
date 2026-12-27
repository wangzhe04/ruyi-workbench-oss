// One small still of a motion for lists, its cover. It shares the figure and the renderer with the player, but has a canvas
// of its own. Which moment, which side and what stands behind it is decided in motion-stage-cover.js.
import { openTake, createPainter, looks } from './motion-stage-scene.js';
import { createRenderer, canDraw } from './motion-stage-gl.js';
import { bodyFor } from './motion-stage.js';
import { limbMesh } from './motion-stage-body.js';
import { samplePose, present } from './motion-stage-data.js';
import { coverPlan } from './motion-stage-cover.js';
import { fitDistance, lookAt, multiply, orbitEye, perspective } from './motion-stage-math.js';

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
      // Everything that has to be inside of the picture.
      const points=[];
      const framed=(frame,joints=null)=>take.people.forEach(p=>{
        if (!present(p.person,frame)) return;
        const pose=samplePose(p.person,scene.frames,frame);
        for (let i=0;i<p.person.count;i++) if (!joints || joints(p,i)) points.push([pose[i*3],pose[i*3+1],pose[i*3+2]]);
      });
      framed(plan.frame);
      const behind=(frame,strength,limb=null)=>{
        const extra=earlier.paint(take,frame,{...shown,things:false});
        for (const figure of extra.figures) {
          pane.figures.push({...figure,mesh:limb?limbMesh(figure.mesh,limb):figure.mesh,bones:figure.bones.slice(),ghost:strength,tint:limb?tone.limb:tone.pale});
        }
        earlier.close(extra);
        // Only the ends of a single limb matter for the framing.
        framed(frame,limb?(p,i)=>p.roles && (i===p.roles.L.hand || i===p.roles.R.hand || i===p.roles.L.toe || i===p.roles.R.toe):null);
      };
      for (const past of plan.earlier) behind(past.frame,past.strength);
      for (const past of plan.after?.frames || []) behind(past.frame,past.strength,plan.after.whole?null:plan.after.limb);
      painter.close(pane);

      const size=Math.max(...take.people.map(p=>p.figure?p.figure.size:1));
      const right=[Math.cos(plan.yaw),0,-Math.sin(plan.yaw)], along=points.map(q=>q[0]*right[0]+q[2]*right[2]);
      const low=Math.min(...along), high=Math.max(...along), top=Math.max(...points.map(q=>q[1]))+.14*size-take.ground;
      // The middle of what is seen, on the line through the figures of the chosen moment.
      const middle=[0,1].map(k=>(pane.low[k]+pane.high[k])/2), shift=(low+high)/2-(middle[0]*right[0]+middle[1]*right[2]);
      const target=[middle[0]+right[0]*shift,take.ground+top/2,middle[1]+right[2]*shift];
      // What stands nearer to the eye than the middle looks larger, so it needs more room than its own size.
      const half=Math.tan(lens*Math.PI/360), ahead=[Math.sin(plan.yaw),Math.cos(plan.yaw)];
      let distance=fitDistance({tall:Math.max(top/2+.04*size,.9*size),wide:(high-low)/2+.2*size},lens,width/height,pitch);
      for (const q of points) {
        const near=(q[0]-target[0])*ahead[0]+(q[2]-target[2])*ahead[1], aside=(q[0]-target[0])*right[0]+(q[2]-target[2])*right[2];
        distance=Math.max(distance,near+(Math.abs(aside)+.14*size)/(half*width/height),near+(Math.abs(q[1]-target[1])+.12*size)/half);
      }
      const eye=orbitEye({target,yaw:plan.yaw,pitch,distance});
      const matrix=multiply(perspective(lens,width/height,.05,100),lookAt(eye,target));
      renderer.draw(width,height,[{...pane,viewport:[0,0,width,height],look,camera:{eye,matrix},lineWidth:2,
        focus:{center:[middle[0],take.ground+.6,middle[1]],radius:1.8*Math.max(1,size)},ground:{y:take.ground-.003,center:[target[0],target[2]],radius:6,grid:false,near:pane.near}}]);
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
