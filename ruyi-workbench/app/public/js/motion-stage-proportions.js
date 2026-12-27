// One body for one skeleton. The standing pose a body is grown around is guessed from the motion, so two takes of the same
// character used to guess it a little differently and each grew a body of its own. A skeleton is known again by its joints
// and the lengths of its bones, which do not depend on what it does; it then keeps the standing pose guessed first.
const known=[];
const near=.002, kept=16;

// Lengths of all bones, the middle one of the sampled poses.
function lengths(person,samples) {
  return Array.from(person.parents,(p,i)=>{
    if (p<0) return 0;
    const list=samples.map(P=>Math.hypot(P[i*3]-P[p*3],P[i*3+1]-P[p*3+1],P[i*3+2]-P[p*3+2])).sort((a,b)=>a-b);
    return list[list.length>>1];
  });
}

export function sameProportions(person,samples,make) {
  const rig=person.joints.join('\n')+'|'+person.parents.join(), sizes=lengths(person,samples);
  const at=known.findIndex(k=>k.rig===rig && k.sizes.every((v,i)=>Math.abs(v-sizes[i])<near));
  const entry=at<0?{rig,sizes,pose:make()}:known.splice(at,1)[0];
  known.push(entry);
  if (known.length>kept) known.shift();
  return entry.pose;
}
