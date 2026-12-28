// node e2e.js <repo> <lanes> <out folder> [name …|re:pattern] : run-all.js's own function for one suite, without its start (which stops every
// test browser of the machine and prunes temp folders) and without its unit gate. The suites it keeps apart run alone; reds are repeated once.
const fs=require('fs'),path=require('path'),Module=require('module');
const [repo,lanes,out,...want]=process.argv.slice(2),dir=path.join(repo,'dev-harness'),file=path.join(dir,'run-all.js');fs.mkdirSync(out,{recursive:true});
const m=new Module(file,module);m.filename=file;m.paths=Module._nodeModulePaths(dir);
const src=fs.readFileSync(file,'utf8').replace(/^#!.*/,''),end='main().catch(e => {';if(src.split(end).length!==2)throw Error('run-all changed');
m._compile(src.split(end)[0]+'\nmodule.exports={runOne,SKIP,PARALLEL_EXCLUSIVE,listE2e,failLines,KNOWN_FAILURE};',file);
const {runOne,PARALLEL_EXCLUSIVE:alone,listE2e,failLines,KNOWN_FAILURE:known}=m.exports;
const picked=listE2e().filter(f=>!want.length||want.some(w=>w.startsWith('re:')?new RegExp(w.slice(3)).test(f):f===w||f===w+'.e2e.js'));
const many=picked.filter(f=>!alone.has(f)),last=picked.filter(f=>alone.has(f)),t0=Date.now(),red=[],min=()=>((Date.now()-t0)/6e4).toFixed(1);
const log=l=>{console.log(l);fs.appendFileSync(path.join(out,'progress.txt'),l+'\n')};
const one=async(f,tag)=>{const r=await runOne(f);if(!r.ok||tag)fs.writeFileSync(path.join(out,f+tag+'.log'),r.out);r.why=(r.timedOut?'TIMEOUT ':'exit '+r.status+' ')+(r.ms/1e3).toFixed(0)+'s\n'+failLines(r.out).slice(0,6).map(l=>'     '+l.slice(0,260)).join('\n');fs.appendFileSync(path.join(out,'times.txt'),`${f}\t${r.ok}\t${r.ms}\n`);return r};
(async()=>{let i=0,n=0;log(`${many.length} side by side in ${lanes} lanes, ${last.length} alone`);
 await Promise.all(Array.from({length:+lanes},async()=>{while(i<many.length){const f=many[i++],r=await one(f,'');n++;if(!r.ok){red.push(f);log(`RED ${f} ${r.why}`)}if(n%50===0)log(`${n}/${many.length} after ${min()} min`)}}));
 log(`side by side done after ${min()} min`);for(const f of last){const r=await one(f,'');if(!r.ok){red.push(f);log(`RED alone ${f} ${r.why}`)}}
 const stay=[];for(const f of red){const r=await one(f,'.again');log(`${r.ok?'green when repeated':known[f]?'known failure':'STILL RED'} ${f} ${r.ok?'':r.why}`);if(!r.ok&&!known[f])stay.push(f)}
 log(`DONE ${picked.length-red.length}/${picked.length} green at once, ${red.length-stay.length} green when repeated or known, ${stay.length} red, ${min()} min`);process.exit(stay.length?1:0)})();
