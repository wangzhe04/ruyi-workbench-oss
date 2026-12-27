// What a work is called on the page, the line under its name, and what a saved file is called. The server says the name
// (src/04jbn): it comes from the call that made the work, from the person, or out of what the person said.
// The home page needs this file, so it brings nothing along.

// One line of a component or a model: no control characters, no direction marks, never longer than `size`. The joiner that
// makes one picture out of two emoji stays, and none is cut in half.
const loose=/[\u0000-\u001f\u007f\u200b\u200c\u200e\u200f\u2028-\u202e\u2066-\u2069]+|(?<![\p{Extended_Pictographic}\p{Emoji_Modifier}\ufe0f])\u200d+|\u200d+(?!\p{Extended_Pictographic})/gu;
export const plain=(value,size=80)=>typeof value==='string'
  ? [...value.replace(loose,' ').replace(/\s+/g,' ').trim()].slice(0,size).join('').replace(/\u200d$/,'') : '';
export const positive=n=>Number.isSafeInteger(n) && n>0;

// "Wave", and for the second one that is called so "Wave 2". Nothing for a work without a name.
export const workTitle=work=>{ const name=plain(work?.name,48); return name && name+(positive(work.n) && work.n>1?' '+work.n:''); };
// What is different about it. Without that what the person said, where that says more than the name does.
export function workNote(work,say) {
  const change=plain(work?.change,90), said=plain(work?.said,160);
  // A name that was taken out of these words already says most of them.
  return change || (said && (!work.name || work.by==='source' || [...said].length>[...plain(work.name,48)].length+(work.by==='said'?9:3))?say(said):'');
}
// Which conversation made it, where that is not the open one.
export const workElsewhere=(work,say)=>{ const title=plain(work?.elsewhere,40); return title?say(title):''; };
// The name of a file: that of the work without what Windows does not allow, "Wave.glb", and "Wave-2.glb" for the second one.
export function workFile(work,ext,fallback) {
  const kind=/^[a-z0-9]{1,5}$/i.test(ext||'')?'.'+ext.toLowerCase():'', name=plain(work?.name,48).replace(/[<>:"/\\|?*]+/g,'').replace(/\s+/g,' ').replace(/^[. ]+|[. ]+$/g,'');
  const title=name?name.replace(/^(?:con|prn|aux|nul|com[\d¹²³]|lpt[\d¹²³])(?= *(?:\.|$))/i,'$&_')+(positive(work.n) && work.n>1?'-'+work.n:''):fallback;
  return title+(typeof work?.edition==='string' && /^[\p{L}\d]{1,24}$/u.test(work.edition)?'-'+work.edition:'')+kind;
}
export const extensionOf=file=>/\.([A-Za-z0-9]{1,5})$/.exec(typeof file==='string'?file:'')?.[1] || '';
