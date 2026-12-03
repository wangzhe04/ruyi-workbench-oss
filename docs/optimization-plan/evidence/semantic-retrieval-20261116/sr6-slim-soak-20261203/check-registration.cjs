'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const dir=__dirname, run=path.join(dir,'run1'), temp=path.join(run,'home','Temp'), data=path.join(run,'data');
const sha=buffer=>crypto.createHash('sha256').update(buffer).digest('hex');
const id=file=>{const s=fs.lstatSync(file,{bigint:true});return [String(s.dev),String(s.ino),String(s.birthtimeNs)];};
const profiles=fs.readdirSync(temp).filter(n=>/^ruyi-gemma2-[a-f0-9]{64}$/.test(n));assert.equal(profiles.length,1);
const homes=path.join(temp,profiles[0],'resident-homes'),registry=path.join(data,'gemma2-resident-owners');
const files=fs.readdirSync(registry),names=fs.readdirSync(homes);
const result={at:new Date().toISOString(),homeParent:id(homes),registryParent:id(registry),privateHomeCount:names.length,ownerReceiptCount:files.length};
if (process.argv[2]==='after') {
 const before=JSON.parse(fs.readFileSync(path.join(dir,'registration-before.json')));
 assert.deepEqual(result.homeParent,before.homeParent);assert.deepEqual(result.registryParent,before.registryParent);
 assert.deepEqual(names,[]);assert.deepEqual(files,[]);
} else {
 assert.equal(names.length,1);assert.equal(files.length,1);
 const home=path.join(homes,names[0]),marker=path.join(home,'OWNER.json'),receipt=path.join(registry,files[0]);
 const b=fs.readFileSync(receipt),v=JSON.parse(b),mark=fs.readFileSync(marker);
 assert.ok(files[0].endsWith('-'+sha(b)+'.json'));assert.equal(names[0],v.token);assert.equal(JSON.parse(mark).token,v.token);assert.equal(JSON.parse(mark).scope,v.scope);
 assert.deepEqual(v.proof.directory,id(home));assert.deepEqual(v.proof.markerId,id(marker));assert.equal(v.proof.markerHash,sha(mark));
 for (const [name,expected] of Object.entries(v.proof.folders)) assert.deepEqual(id(path.join(home,name)),expected);
 const frame=JSON.parse(fs.readFileSync(path.join(run,'samples.jsonl'),'utf8').split('\n')[0]);
 for (const [k,r] of [['service',frame.service],['worker',frame.model]]) {
   assert.equal(v[k].pid,r.pid);assert.equal(v[k].creationFileTime,r.born);
 }
 Object.assign(result,{ownerHomeTokenSha256:sha(names[0]),ownerMarkerSha256:sha(mark),ownerReceiptSha256:sha(b),privateDirectory:id(home),markerId:id(marker),folders:v.proof.folders,service:v.service,model:v.worker,scope:v.scope});
}
fs.writeFileSync(path.join(dir,'registration-'+process.argv[2]+'.json'),JSON.stringify(result,null,2)+'\n',{flag:'wx'});
console.log(result.at,result.privateHomeCount,result.ownerReceiptCount);
