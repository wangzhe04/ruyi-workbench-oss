// compare-repeat350.cjs [folder] : how many of the 700 sealed questions gave another result than in the test of 3.3.0. Prints numbers only, never a question.
const f=require('fs'),p=require('path'),d=process.argv[2]||'C:/ry/sg350/F',r=n=>JSON.parse(f.readFileSync(p.join(d,n)));
const n=f.readdirSync(d).filter(x=>/^repeat-/.test(x)&&x!=='repeat-3a5867ab699c.json').map(x=>[f.statSync(p.join(d,x)).mtimeMs,x]).sort((a,b)=>b[0]-a[0])[0];
if(!n){console.log('no repeat file yet');process.exit(2);}
const a=new Map(r('run.json').rows.map(x=>[x.id,x])),b=r(n[1]),o=b.rows.filter(x=>{const y=a.get(x.id);return !y||x.error||x.rank!==y.rank||x.related!==y.related||x.digest!==y.digest});
const kinds={};for(const x of o){const y=a.get(x.id)||{};const k=x.error?'error':x.rank!==y.rank?(x.rank==null||y.rank!=null&&x.rank>y.rank?'later or gone':'earlier or new'):x.related!==y.related?'related differs':'same place, other text shown';kinds[k]=(kinds[k]||0)+1;}
console.log(n[1],b.rows.length+' questions,',o.length+' with another result,',b.passages+' passages (then '+r('run.json').passages+')',JSON.stringify(kinds));process.exit(o.length||b.rows.length!==a.size?1:0);
