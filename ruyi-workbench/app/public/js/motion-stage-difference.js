// Compare joints in metres at the same elapsed time. Follow the hips horizontally so a
// different starting point does not colour the whole figure.
import { rolesOf, changeWeights } from './motion-stage-body.js';
import { jointAt, present } from './motion-stage-data.js';

function track(scene,person) {
  const roles=rolesOf(person);
  if (!roles) return null;
  const joints={head:[roles.head],body:[roles.hips,roles.chest]};
  for (const side of ['L','R']) {
    const r=roles[side];
    joints['arm'+side]=[r.arm,r.fore,r.hand];
    joints['leg'+side]=[r.shin,r.foot,r.toe];
  }
  const at=(frame,j)=>jointAt(person,scene.frames,frame,j);
  const start=at(0,roles.hips);
  return seconds=>{
    const frame=Math.min(scene.frames-1,Math.round(seconds*scene.fps));
    if (!present(person,frame)) return null;
    const hips=at(frame,roles.hips), parts={};
    for (const [name,ids] of Object.entries(joints)) parts[name]=ids.filter(Number.isInteger).map(j=>{
      const [x,y,z]=at(frame,j);
      if (j===roles.hips) return [x-start[0],y,z-start[2]];
      return [x-hips[0],y,z-hips[2]];
    });
    return parts;
  };
}

export function differences(scenes) {
  const tracks=scenes.map(scene=>scene.characters.map(person=>track(scene,person)));
  const readings=scenes.map(()=>({hand:-Infinity,head:Infinity}));
  function measure(seconds,paint) {
    const base=tracks[0].map(get=>get?.(seconds));
    let total=0;
    const weights=tracks.map((people,i)=>people.map((get,j)=>{
      const pose=i?get?.(seconds):base[j], origin=base[j];
      if (!pose || !origin) return null;
      if (!paint && j===0) {
        readings[i].hand=Math.max(readings[i].hand,pose.armL[2][1],pose.armR[2][1]);
        if (pose.head.length) readings[i].head=Math.min(readings[i].head,pose.head[0][1]);
      }
      const ink={};
      for (const [part,points] of Object.entries(pose)) {
        let gap=0;
        for (let k=0;k<points.length && k<origin[part].length;k++) {
          const [a,b,c]=origin[part][k], [x,y,z]=points[k];
          gap=Math.max(gap,Math.hypot(x-a,y-b,z-c));
        }
        total+=gap*gap;
        ink[part]=Math.max(0,Math.min(1,(gap-.025)/.07));
      }
      return paint?changeWeights(ink):null;
    }));
    return paint?weights:total;
  }
  let at=0, best=0;
  const fps=scenes[0].fps, frames=Math.max(...scenes.map(s=>Math.round(s.frames*fps/s.fps)));
  const step=Math.max(1,Math.ceil(frames/9600));
  for (let frame=0;frame<frames;frame+=step) {
    const score=measure(frame/fps,false);
    if (score>best) { best=score; at=frame/fps; }
  }
  return {at,different:best>.000625,readings,weights:seconds=>measure(seconds,true)};
}
