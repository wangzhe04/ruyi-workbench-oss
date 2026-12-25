// In a merge whose dev-harness/read-frontend-css.js conflicts: keeps the notes of both sides, proves both former fingerprints from HEAD and MERGE_HEAD, writes the new one. Stops if a proof fails or a style sheet is still open.
const fs=require('fs'),cp=require('child_process');const f='dev-harness/read-frontend-css.js';let s=fs.readFileSync(f,'utf8');
const open=cp.execFileSync('git',['diff','--name-only','--diff-filter=U'],{encoding:'utf8'}).split('\n').filter(x=>x.endsWith('.css'));if(open.length){console.log('style sheets still open:',open.join(' '));process.exit(1)}
const out=cp.execFileSync('node',[require('path').join(__dirname,'css-pin.js')],{encoding:'utf8'});const v=n=>new RegExp('^'+n+' ([0-9a-f]{64})','m').exec(out)[1];
const pins=[...s.matchAll(/LEGACY_STYLES_SHA256 = '([0-9a-f]{64})'/g)].map(m=>m[1]);const [H,T,N]=['HEAD','MERGE_HEAD','NOW'].map(v);
if(pins.length!==2||pins[0]!==H||pins[1]!==T){console.log('proof failed',pins,H,T);process.exit(1)}
const nl=s.includes('\r\n')?'\r\n':'\n';const m=/<{7} [^\n]*\n([\s\S]*?)={7}\r?\n([\s\S]*?)>{7} [^\n]*\n/.exec(s);const lines=b=>b.split(/\r?\n/).filter(l=>l&&!l.startsWith('const LEGACY'));
const a=lines(m[1]),b=lines(m[2]).filter(l=>!a.includes(l)&&!s.slice(0,m.index).includes(l));const from=out.split('\n').filter(l=>/\.css/.test(l)).map(l=>l.trim()).join('；');
const note=N===H?[]:[`// 合并（两边的前值 ${H.slice(0,8)}… 与 ${T.slice(0,8)}…）：${from}。按 HEAD 和 MERGE_HEAD 的各层重算，两个前值都复现（算法自证已做），重钉。`];
s=s.slice(0,m.index)+[...a,...b,...note,`const LEGACY_STYLES_SHA256 = '${N}';`].join(nl)+nl+s.slice(m.index+m[0].length);if(/^<{7} /m.test(s)){console.log('more than one conflict');process.exit(1)}
fs.writeFileSync(f,s);console.log('style fingerprint',N.slice(0,12),N===H?'(as HEAD)':'(new)');
