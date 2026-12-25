// node css-pin.js: proves both former values and prints the new one, for a merge in progress (HEAD and MERGE_HEAD)
const fs=require('fs'),cp=require('child_process'),crypto=require('crypto');const src=fs.readFileSync('dev-harness/read-frontend-css.js','utf8');
const clean=src.replace(/<{7} [^\n]*\n([\s\S]*?)={7}\r?\n[\s\S]*?>{7} [^\n]*\n/g,'$1');const M={exports:{}};new Function('module','require','__dirname',clean)(M,require,require('path').resolve('dev-harness'));
const src2=clean.slice(clean.indexOf('const CSS_PAYLOAD_GROUPS'));const groups=(()=>{const f=new Function('CHAT_CSS_ROUTES',src2.slice(0,src2.indexOf(']);')+3)+'\nreturn CSS_PAYLOAD_GROUPS;');return f(M.exports.CHAT_CSS_ROUTES)})();
const at=(ref,route)=>(ref?cp.execFileSync('git',['show',ref+':ruyi-workbench/app/public/'+route],{encoding:'utf8',maxBuffer:1e8}):fs.readFileSync('ruyi-workbench/app/public/'+route,'utf8')).replace(/\r\n/g,'\n');
const sum=ref=>crypto.createHash('sha256').update(groups.map(g=>(Array.isArray(g)?g:[g]).map(r=>{const s=at(ref,r);return s.slice(s.indexOf('\n')+1)}).join('')).join('\n')).digest('hex');
console.log('HEAD',sum('HEAD'));console.log('MERGE_HEAD',sum('MERGE_HEAD'));console.log('NOW',sum(''));for(const r of groups.flat())if(at('HEAD',r)!==at('',r)||at('MERGE_HEAD',r)!==at('',r))console.log(r,at('HEAD',r)===at('',r)?'= HEAD':'',at('MERGE_HEAD',r)===at('',r)?'= MERGE_HEAD':'');
