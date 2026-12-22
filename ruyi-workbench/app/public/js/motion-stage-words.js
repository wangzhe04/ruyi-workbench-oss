// Short words for the places the motion engine marks. The engine writes whole English sentences with numbers and advice for the
// agent. Under the player there is room for "what and where", in the language of the page, and the sentence itself stays one
// click away. Text a person wrote (key poses, events of a timeline) is never touched. No DOM.

const part=String.raw`(?:the )?([\w' .-]{1,48}?)`;
const re=(...pieces)=>new RegExp(pieces.join(''),'i');
// [kind, pattern, how the groups are used]. The first one that fits wins. a and b are who and what: body parts are translated,
// names of things stay as they are.
const rows=[
  ['floor',re('^',part,String.raw` (?:is|are) -?[\d.]+ m below the floor`)],
  ['inside',re('^',part,String.raw` (?:is|are) [\d.]+ (?:c?m) inside `,part,String.raw`(?: at frame| \(|[.,](?:\s|$)|$)`)],
  ['near',re('^',part,String.raw` passes `,part,String.raw` with [\d.]+ cm of air`)],
  ['range',re('^',part,String.raw` is (?:behind|across|in front of|above|below|away from) `,part,String.raw` by [\d.]+ degrees`)],
  ['reach',re('^',part,String.raw` is [\d.]+ m out of reach`)],
  ['bent',re('^',part,String.raw` is (?:bent|turned|twisted|stretched|raised|lifted)\b.* by [\d.]+ degrees`)],
  ['angle',re('^',part,String.raw`(?: wrist)? is at \w*degrees `)],
  ['aim',re(String.raw`^The thumb side of `,part,String.raw` misses the asked direction`)],
  ['aim',re('^What ',part,String.raw` holds (?:misses the asked direction|points )`)],
  ['aim',re('^',part,String.raw` palm faces [\d.]+ degrees away from the asked`)],
  ['place',re('^',part,String.raw` at frame \d+ misses its position`)],
  ['place',re('^',part,String.raw` position at frame \d+ is [\d.]+ m off`)],
  ['sudden',re('^',part,String.raw` (?:turns|jumps by) [\d.]+ degrees (?:from frame|in one frame)`)],
  ['skips',re('^',part,String.raw` jumps by `)],
  ['stiff',re('^',part,String.raw` stays stiff`)],
  ['balance',re('^The weight hangs ')],
  ['floats',re('^Nothing carries the body')],
  ['lowered',re('^The pelvis (?:was lowered|sinks)')],
  ['seatRise',re('^(?:The hips leave the seat|The weight is [\\d.]+ cm away from the feet when)')],
  ['seatDrop',re('^The hips hit the seat')],
  ['join',re('^Rough joins')],
  ['slides',re('^',part,String.raw` (?:is in support up to frame|drifts [\d.]+ m|slides [\d.]+ c?m (?:while it is down|on its support))`)],
  ['place',re('^',part,String.raw` turns on its \w+, so at frame`)],
  ['fast',re('^',part,String.raw` shoots [\d.]+ m`)],
  ['sideways',re('^The body walks sideways')],
  ['even',re('^The rhythm may be too even')],
  ['stride',re('^',part,String.raw` travels [\d.]+ m in one step`)],
  ['knee',re('^',part,String.raw` turns back by`)],
  ['alone',re('^',part,String.raw` (?:starts to move|speeds up|brakes) by itself`)],
  ['stops',re('^',part,String.raw` stops dead`)],
  ['fast',re('^(?:The edge of )?',part,String.raw` (?:goes|moves at) [\d.]+ m/s`)],
  ['heavy',re('^',part,String.raw` would have to give [\d.]+ N`)],
  ['heavy',re(String.raw`^'?`,part,String.raw`'? takes [\d.]+ N of `,part,' at frame'),'ba'],
  ['armAlone',re('^',part,' alone moves ')],
  ['brace',re('^No foot stands while ')],
  ['grip',re('^',part,' runs away from ',part,' that should hold it')],
  ['grip',re('^',part,' is (?:behind|beside) ',part,': the palm')],
  ['grip',re('^',part,' runs along the fingers of ',part,' \\(')],
  ['grip',re('^',part,String.raw` palm is [\d.]+ cm beside `,part,' while'),'ba'],
  ['grip',re('^The fingers of ',part,' stay open on ',part,' \\('),'ba'],
  ['grip',re('^',part,' (?:comes to|leaves) ',part,'(?: as a closed fist| at frame)'),'ba'],
  ['grip',re('^',part,String.raw` slides [\d.]+ cm along `,part,' while it holds'),'ba'],
  ['grip',re('^',part,' moves ',part,' with open fingers'),'ba'],
  ['early',re('^',part,String.raw` moves at frame \d+, (?:in the same frame|one frame after)`)],
  ['askew',re(String.raw`^'?`,part,String.raw`'? lies (?:[\d.]+ degrees askew|the other way round)`)],
  ['askew',re(String.raw`^(?:snap pulls|The (?:left|right) hand takes) '?`,part,String.raw`'? (?:[\d.]+ m into|at frame)`)],
  ['eyes',re('^The eyes ')],
  ['headTurn',re('^The head stops ')],
  ['blow',re('^The blow at frame ')],
  ['accent',re('^The accent at frame ')],
  ['swing',re(String.raw`^The tip of '?`,part,String.raw`'? loses its speed`)],
  ['together',re(String.raw`^(?:\d+ of \d+ body parts |Many joints start, peak and arrive)`)],
  ['rest',re('^Things that belong to a part of the motion')],
  ['clip',re(String.raw`^Clip (\d+) joins`)],
  ['taken',re('^',part,' goes to ',part,'$')],
  ['release',re('^',part,' is let go$')],
  ['touch',re('^',part,' on ',part,String.raw` \(\w+\)$`)]
];
// Engines that name the finding do not depend on their wording.
const codes={clipping:'inside',self_clipping:'inside',close_shave:'near',floats:'floats',off_balance:'balance',grip_beside:'grip',grip_faces_away:'grip',grip_along:'grip',
  grip_open:'grip',grip_slides:'grip',open_hand_pulls:'grip',arrives_closed:'grip',leaves_closed:'grip',no_grip_first:'early',hand_left_behind:'grip',part_jumps:'skips',
  part_too_fast:'fast',hand_flies:'fast',moves_alone:'alone',brakes_alone:'alone',stops_dead:'stops',too_heavy:'heavy',arm_alone:'armAlone',no_brace:'brace',
  rises_without_feet:'seatRise',rises_behind_feet:'seatRise',drops_on_seat:'seatDrop',frozen_part:'stiff',all_at_once:'together',never_looks:'eyes',looks_late:'eyes'};
// Kinds that say enough without a name.
const bare=new Set(['sideways','even','balance','floats','lowered','seatRise','seatDrop','join','brace','eyes','headTurn','blow','accent','together','rest']);

const partNames=[['forearm',/^(?:fore ?arm|lower arm)$/],['upperArm',/^upper ?arm$/],['arm',/^arm$/],['hand',/^hand$/],['wrist',/^(?:hand )?wrist$/],['palm',/^palm$/],['thumb',/^thumb$/],
  ['fingers',/^fingers?$/],['elbow',/^elbow$/],['shoulder',/^(?:shoulder|clavicle)$/],['thigh',/^(?:thigh|upper leg)$/],['shin',/^(?:shin|calf|lower leg)$/],['leg',/^leg$/],['knee',/^knee$/],
  ['foot',/^foot$/],['ankle',/^ankle$/],['heel',/^heel$/],['toes',/^toes?(?: ?base)?$/],['head',/^head$/],['neck',/^neck ?\d?$/],['cheek',/^cheek$/],['jaw',/^jaw$/],
  ['torso',/^(?:torso|trunk|spine ?\d?|back)$/],['chest',/^chest$/],['belly',/^(?:belly|stomach)$/],['hips',/^(?:hips?|pelvis)$/],['body',/^body$/]];

// Things that kits and examples call by a plain English word.
const thingNames=new Set(['door','rearDoor','farDoor','doorLeaf','doorFrame','doorFrameTop','doorFrameFront','doorHandle','handle','insidePull','armrest','doorArmrest','steeringWheel','wheel','sill','step','roof',
  'roofEdge','aPillar','aPost','bPillar','hingePillar','windowTop','seat','seatBack','farSeat','farSeatBack','dashboard','console','bonnet','boot','sidePanel','floor','ground','bench','chair','table','sword','cup','crate','ball']);

// "a.left-hand", "leftHand", "LeftForeArm", "the left forearm" are one and the same. Anything else is the name of a thing.
export function partText(raw,t) {
  const name=String(raw || '').trim().replace(/^(?:the|an?) /i,''), dot=/^(\w{1,24})\.(.+)$/.exec(name), own=dot?dot[2]:name;
  const words=own.replace(/([a-z\d])([A-Z])/g,'$1 $2').replace(/[-_]+/g,' ').toLowerCase().trim(), side=/^(left|right) (.+)$/.exec(words), bareName=side?side[2]:words;
  const known=partNames.find(([,pattern])=>pattern.test(bareName));
  if (!known) {
    const thing=words.replace(/ (\w)/g,(_,c)=>c.toUpperCase());
    return thingNames.has(thing)?t('hl.stage.thing.'+thing):name.slice(0,40);
  }
  let said=t('hl.stage.part.'+known[0]);
  if (side) said=t('hl.stage.sided',{side:t('hl.stage.side.'+side[1]),part:said});
  return dot?t('hl.stage.whose',{who:dot[1],part:said}):said;
}

// A name of a thing next to Chinese gets some air. A sentence starts with a capital, the name of a thing or a performer stays as it is.
const starts=/^(?:left|right|forearm|upper arm|arm|hand|wrist|palm|thumb|fingers|elbow|shoulder|thigh|shin|leg|knee|foot|ankle|heel|toes|head|neck|cheek|jaw|torso|chest|belly|hips|body) /;
const tidy=words=>(starts.test(words)?words[0].toUpperCase()+words.slice(1):words)
  .replace(/([\w.])([\u4e00-\u9fff])/g,'$1 $2').replace(/([\u4e00-\u9fff])([\w.])/g,'$1 $2');

function understood(m,t) {
  const label=m.label;
  for (const [kind,pattern,order] of rows) {
    const hit=pattern.exec(label);
    if (!hit) continue;
    if (bare.has(kind)) return t('hl.stage.say.'+kind);
    if (kind==='clip') return t('hl.stage.say.clip',{n:hit[1]});
    const [a,b]=order==='ba'?[hit[2],hit[1]]:[hit[1],hit[2]];
    return t('hl.stage.say.'+kind,{a:partText(a,t),b:b===undefined?'':partText(b,t)});
  }
  const kind=Object.hasOwn(codes,m.code || '')?codes[m.code]:'';
  if (!kind) return '';
  if (bare.has(kind)) return t('hl.stage.say.'+kind);
  // The sentence is new, its meaning is not. Say the part it is about, if there is one.
  return ['inside','near'].includes(kind) || !m.joint?'':t('hl.stage.say.'+kind,{a:partText(m.joint,t),b:''});
}

// {short, plain, full}: what a chip says, whether that is no more than the kind of the place, and the sentence behind it ('' when
// the chip already says everything).
export function markText(m,t) {
  const kind=t('hl.stage.mark.'+m.kind), label=m.label || '';
  if (!label || m.kind==='review' && label==='Worth a look') return {short:kind,plain:true,full:''};
  if (m.kind==='key') return {short:label,plain:false,full:label.length>28?label:''};
  const said=understood(m,t);
  if (said) return {short:tidy(said),plain:false,full:label};
  // Unknown words of the engine: a long English sentence only says that there is something to look at.
  const foreign=['warning','review'].includes(m.kind) && label.length>32 && !/[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/.test(label);
  return foreign?{short:kind,plain:true,full:label}:{short:label,plain:false,full:label.length>28?label:''};
}
