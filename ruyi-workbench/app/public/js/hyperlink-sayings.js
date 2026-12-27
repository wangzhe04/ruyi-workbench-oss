// The conclusions of the motion engine in the language of the page. The engine gives each one a code, the part of the body,
// how much and the frames (docs/components/findings-v1). What it means stands in the texts under hl.says, by code. A code
// without words of its own goes by its group, and then the sentence of the engine stands below it.
import { hasTranslation, t } from './i18n.js';
import { count, plain } from './hyperlink-core.js';

const families=['joint','scene','space','look'], bases='forearm,shoulder,fingers,elbow,wrist,ankle,thigh,torso,chest,pelvis,hand,foot,knee,shin,palm,toes,neck,head,body,arm,leg,hip'.split(',');
const tidy=n=>String(Number(n.toFixed(Math.abs(n)<10?1:0)));
// "left-hand", "left hand", "anna.left foot": the side and the part, or nothing for a name that nobody here knows.
export function partName(value) {
  const words=plain(value,80).toLowerCase(), base=bases.find(b=>words.includes(b)) || (/\bhips\b/.test(words)?'pelvis':''), side=['left','right'].find(s=>words.includes(s));
  if (!base) return '';
  const part=t('hl.part.'+base);
  return side?t('hl.part.sided',{side:t('hl.part.'+side),part}):part;
}
export function howMuch({value,limit,unit}) {
  if (!Number.isFinite(value)) return '';
  const near=Math.max(Math.abs(value),Math.abs(limit)||0)<1, kinds={m:near?['cm',100]:['m',1],degrees:['degrees',1],'m/s':['ms',1],frames:['frames',1],s:['s',1],cm:['cm',1]}, [key,times]=kinds[unit]||[];
  if (!key) return '';
  const say=n=>t('hl.much.'+key,{n:tidy(n*times)});
  return limit>0 && limit<value?t('hl.much.of',{n:say(value),limit:say(limit)}):say(value);
}
// From when to when, on the clock of the player. `fps`: of this file.
export function when(frames,fps) {
  if (!Array.isArray(frames) || !frames.every(count) || !(fps>0)) return '';
  const [start,end]=frames.map((f,i)=>((f+i)/fps).toFixed(1));
  return start===end || frames[1]-frames[0]<2?t('hl.when.at',{at:start}):t('hl.when.span',{start,end});
}
// {main, about, at, own}: the sentence, part and size in one short line, from when to when, and the sentence of the engine
// where ours only names the group. `fps` of the file it is about.
export function saying(f,fps=30) {
  if (typeof f?.code!=='string') return null;
  const exact='hl.says.'+f.code, family=families.find(name=>f.code.startsWith(name+'_')), group='hl.says.group.'+f.group;
  const known=hasTranslation(exact) && !['warning','problem'].includes(f.code)?exact:family?'hl.says.'+family:'';
  return {main:t(known || (hasTranslation(group)?group:'hl.says.group.other')),about:[partName(f.args?.part),howMuch(f)].filter(Boolean).join(' · '),at:when(f.frames,fps),own:known?'':plain(f.text,300)};
}
