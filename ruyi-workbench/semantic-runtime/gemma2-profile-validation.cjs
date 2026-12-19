'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const hash=b=>crypto.createHash('sha256').update(b).digest('hex');
const IMPLEMENTATIONS=Object.freeze({'embeddinggemma2-live-contract.cjs':'677ec5efeb2441547cdf61a22087f58fad7c2d84971c9512fa400fbdd86216a2','embeddinggemma2-live-worker.cjs':'02fc57603f9211bf4641e9126dd2f3796720f1ea4459c835e9c62bb9b6e01ca7','embeddinggemma2-live-host.cjs':'c7ca0d5e2416049907d15606f55ef314ab714d19bb92f116061dd26ca8186eb2','embeddinggemma2-live-profile-prepare.cjs':'9eb27df19aebc8b6cd4e208a52b76e36ad4954abc783646a5355e46cd7a6a95c'});
const ASSETS=Object.freeze({'config.json':[5031,'8d011bfe08b5e345bbe0b81e5c6fd02c381920b345b986047bc2a33ce7b90d1d'],'tokenizer.json':[32170510,'4d777ef5bdc1aa36227abdfb77c3e49e7b9c892d16e1b6bda41c393504828be4'],'tokenizer_config.json':[1599,'17bd5d6e9364ca49a534e1502076593317c298d4a663623091ed45388f004874'],'onnx/model_q4.onnx':[490742,'f9eeba97acddf139b8ee2ddf04bc30dceafa88de93fadf74d7644e0d61a477a9'],'onnx/model_q4.onnx_data':[174028800,'c3975f2d1ab7a1878ae31a7d7a9b7804a827aff3800b60dfceafce21cac3df49'],'README.md':[28720,'4fe21bf1b86938ac62c7cd2d1511822e4ea6e8654e015e00b06a72676b5420e6']});
const RELEASE_RUNTIME_NOTICE = Object.freeze({
  bytes: 971, sha256: 'c01c87d48eb63f315448f4670af66f853326b0a839c3e96d1e1ae82fbc530d46'
});
const LICENSE_FILES = [
  // The original build profile and previously distributed packages carry the first notice.
  ['runtimeRoot','licenses/NOTICE.txt',426,'56d0289365348977c21a3b53472afad991893276f88160ba4171059995dfe58b',RELEASE_RUNTIME_NOTICE],
  ['runtimeRoot','licenses/onnxruntime-LICENSE',1073,'2f07c72751aed99790b8a4869cf2311df85a860b22ded05fa22803587a48922c'],
  ['runtimeRoot','licenses/onnxruntime-ThirdPartyNotices.txt',338088,'143764b952fdb1a7c69ce653bfba74a7744d6a8a573bfb73e235fba356c83de3'],
  ['assetsRoot','licenses/Apache-2.0.txt',11358,'cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30'],
  ['assetsRoot','licenses/google-model-card.md',22234,'2c058c304c68221f1de80979594036eff3972b2bce686bb7b0f43621a6b0b011'],
  ['assetsRoot','licenses/NOTICE.txt',543,'12ceb6e16bf4a778604bdb40968dc619e5d7fda14aa50fd249e5e27c98314b33'],
];
function validate(lock){const bad=()=>{throw Object.assign(Error('semantic.gemma2_profile_contract'),{code:'semantic.gemma2_profile_contract'});},same=(a,b)=>process.platform==='win32'?path.resolve(a).toLowerCase()===path.resolve(b).toLowerCase():path.resolve(a)===path.resolve(b);if(lock?.status!=='FROZEN_EMBEDDINGGEMMA2_CPU_Q4_RESEARCH_HOST'||!Array.isArray(lock.sourceBindings)||lock.sourceBindings.length!==4||!Array.isArray(lock.assets)||lock.assets.length!==6||!Array.isArray(lock.runtimeInventory)||lock.runtimeInventory.length!==586||!Array.isArray(lock.licenseBindings)||!path.isAbsolute(lock.assetsRoot||'')||!path.isAbsolute(lock.runtimeRoot||'')||!path.isAbsolute(lock.workerFile||''))bad();
 if (lock.licenseBindings.length !== LICENSE_FILES.length || !LICENSE_FILES.every(([root, name, bytes, sha256, alternate]) => {
   const binding = lock.licenseBindings.find(item => path.isAbsolute(item?.file || '') && same(item.file, path.join(lock[root], name)));
   return binding && ((binding.bytes === bytes && binding.sha256 === sha256)
     || (alternate && binding.bytes === alternate.bytes && binding.sha256 === alternate.sha256));
 })) bad();
 const found=new Map();for(const b of lock.sourceBindings){if(typeof b.file!=='string'||!path.isAbsolute(b.file)||found.has(path.basename(b.file))||IMPLEMENTATIONS[path.basename(b.file)]!==b.sha256)bad();const stat=fs.lstatSync(b.file);if(!stat.isFile()||stat.isSymbolicLink()||!same(fs.realpathSync(b.file),b.file)||stat.size!==b.bytes||hash(fs.readFileSync(b.file))!==b.sha256)bad();found.set(path.basename(b.file),b);}const dir=path.dirname(found.get('embeddinggemma2-live-contract.cjs').file);if([...found.values()].some(b=>!same(path.dirname(b.file),dir))||!same(lock.workerFile,found.get('embeddinggemma2-live-worker.cjs').file))bad();
 const seen=new Set();for(const a of lock.assets){if(typeof a.path!=='string'||seen.has(a.path)||!ASSETS[a.path]||a.bytes!==ASSETS[a.path][0]||a.sha256!==ASSETS[a.path][1])bad();seen.add(a.path);}if(lock.node?.bytes!==91380224||lock.node?.sha256!=='63c259c81e5d472b5f11c8d506070130cb04a1ecf84b80377a34ed6ec9048088'||!path.isAbsolute(lock.node.file||'')||lock.packageLockSha256!=='31b9cefd9fe37ed94b0da0415fc93bd253d80518d89880f2d72e5e77e0379a3d'||hash(JSON.stringify(lock.runtimeInventory))!=='ac2bfbfad3fdc701518cde5a1a4007402f7dba159f13d152dda547be170a1609')bad();
 const C=require(found.get('embeddinggemma2-live-contract.cjs').file);if(JSON.stringify(lock.spec)!==JSON.stringify(C.SPEC))bad();return C;}
module.exports={validate,IMPLEMENTATIONS,ASSETS,RELEASE_RUNTIME_NOTICE};
