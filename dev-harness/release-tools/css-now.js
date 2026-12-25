// node css-now.js [ref…]: the style fingerprint of the working tree and of commits, with the present order of the layers; reads only
const fs=require('fs'),cp=require('child_process'),crypto=require('crypto');const src=fs.readFileSync('dev-harness/read-frontend-css.js','utf8');
const M={exports:{}};new Function('module','require','__dirname',src)(M,require,require('path').resolve('dev-harness'));
const s2=src.slice(src.indexOf('const CSS_PAYLOAD_GROUPS'));const groups=new Function('CHAT_CSS_ROUTES',s2.slice(0,s2.indexOf(']);')+3)+'\nreturn CSS_PAYLOAD_GROUPS;')(M.exports.CHAT_CSS_ROUTES);
const at=(ref,r)=>(ref?cp.execFileSync('git',['show',ref+':ruyi-workbench/app/public/'+r],{encoding:'utf8',maxBuffer:1e8}):fs.readFileSync('ruyi-workbench/app/public/'+r,'utf8')).replace(/\r\n/g,'\n');
const sum=(ref,mix={})=>crypto.createHash('sha256').update(groups.map(g=>(Array.isArray(g)?g:[g]).map(r=>{const s=at(r in mix?mix[r]:ref,r);return s.slice(s.indexOf('\n')+1)}).join('')).join('\n')).digest('hex');
console.log('NOW',sum(''));for(const ref of process.argv.slice(2)){console.log(ref,sum(ref));for(const r of groups.flat())if(at(ref,r)!==at('',r))console.log('   differs',r)}
console.log('PIN',/LEGACY_STYLES_SHA256 = '(\w+)'/.exec(src)[1]);
