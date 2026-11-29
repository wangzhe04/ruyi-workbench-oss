'use strict';
// Source and pure construction controls only. No C# method, DLL or Win32 API runs.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),crypto=require('node:crypto');
const {constBlock,sliceBlock,bracedBlock}=require('../lib/source-slice'),before=require('../fixtures/work-data-bound-directory-native-before.json');
const {removeQualifiedFlushAnchors,removeCommittedSourceRetirement,removeForwardPlainPublication,removePortableBasicPublication,removePortableMoveParentReceipt,removePortableStageRetirement,removePreservedCloseCertification,restorePreRelativeOpenNative}=require('../lib/preserved-relative-open-inverse');
const {edits,guardNew,guardOld}=require('../lib/owned-restore-historical-inverse-fixture');
const source=fs.readFileSync(path.resolve(__dirname,'../../ruyi-workbench/app/src/13u-migration-center.js'),'utf8'),box=vm.createContext({});
vm.runInContext(constBlock(source,'MIGRATION_SKILL_CAPSULE_NATIVE')+'\nglobalThis.native=MIGRATION_SKILL_CAPSULE_NATIVE;',box);
const native=box.native,method=sliceBlock(native,'  static object FlushStoreDirectoryBound(','  static void FlushStoreDirectoryById('),helper=sliceBlock(native,'  static string NativePath(','  static SafeFileHandle Open(string file)'),bare='CreateFile(root,0xC0000000u,7,IntPtr.Zero,3,0x02200000u,IntPtr.Zero)',qualified='CreateFile(NativePath(root),0xC0000000u,7,IntPtr.Zero,3,0x02200000u,IntPtr.Zero)',sha=text=>crypto.createHash('sha256').update(text).digest('hex');
function constructionGuard(candidate){assert.ok(candidate.includes(qualified),'bound directory open must use the existing namespace constructor');assert.equal(candidate.replace(qualified,bare),before.method,'all original bindings, physical checks and receipt must remain');}
test('historical bare bound method and Rename remain exact negative controls within the current native baseline',()=>{
 assert.ok(method.length>1500);assert.throws(()=>constructionGuard(before.method),/existing namespace constructor/);constructionGuard(method);
 const rename=bracedBlock(native,'static void Rename(');assert.ok(rename.length>1000);
 const originalRename=rename.replace('int size = checked((IntPtr.Size == 8 ? 24 : 16) + name.Length);\n    IntPtr value = Marshal.AllocHGlobal(size);','IntPtr value = Marshal.AllocHGlobal(offset + name.Length);').replace('i<size','i<offset + name.Length').replace('(uint)size, 10','(uint)(offset + name.Length), 10');
 assert.notEqual(originalRename,rename,'the independent short-name ABI inverse must actually apply');
 assert.equal(sha(originalRename),'580077d9bab370584c1192e0e1de5e4efa80207c01d02409f2202f4e0d95cc6d','the ABI inverse still restores the exact historical Rename method');
 // Preserve the historical receipt; later native census/control/alias features
 // legitimately changed the rest of the C# body, not either method under test.
 assert.equal(before.nativeSha256,'491cee21c881189594c105141675b51088e62b850078dbec58d7305fc8b3bdc8');
 let historical=restorePreRelativeOpenNative(native);
 for(const [previous,current] of [...edits].reverse()){assert.equal(historical.split(current).length,2);historical=historical.replace(current,previous);}
 assert.equal(historical.split(guardNew).length,2);historical=historical.replace(guardNew,guardOld);
 assert.equal(sha(historical.replace(rename,originalRename).replace(qualified,bare)),'63fd2c588b19edbf4ae5082668999c5cc7ea8b7099dcc8dcb702c527cd9a18b7','composing the reviewed inverses retains the historical complete native baseline');
});
test('forward plain publication inverse refuses weakened independent readback',()=>{
 const publish=bracedBlock(native,'  static void Publish(');
 const changed=publish.replace('VerifyPortableReadback(wanted,Dict(CapturePreserved(readArgs)));','VerifyPortableReadback(wanted,wanted);');
 assert.notEqual(changed,publish);
 assert.throws(()=>removeForwardPlainPublication(native.replace(publish,changed)),/reviewed forward plain publication/);
});
test('preserved close inverse refuses altered handle retirement semantics',()=>{
 const changed=native.replace('    handle.SetHandleAsInvalid();','    handle.Dispose();');
 assert.notEqual(changed,native);
 assert.throws(()=>removePreservedCloseCertification(changed),/unique preserved close certification change/);
});
test('portable move parent receipt inverse refuses changed helper semantics and receipt fields',()=>{
 const marker='  static void CheckPortableMoveParent(';
 const check=bracedBlock(native,marker);
 const changedCheck=check.replace('CandidateDirectoryId(handle)!=id','CandidateDirectoryId(handle)==id');
 assert.notEqual(changedCheck,check);
 assert.throws(()=>removePortableMoveParentReceipt(native.replace(check,changedCheck)),/reviewed portable move parent check/);
 const open=bracedBlock(native,'  static SafeFileHandle OpenPortableMoveParent(');
 assert.throws(()=>removePortableMoveParentReceipt(native+'\n'+open),/unique portable move parent open/);
 const changedReceipt=native.replace('Str(post.Change)}}});','Str(post.Access)}}});');
 assert.notEqual(changedReceipt,native);
 assert.throws(()=>removePortableMoveParentReceipt(changedReceipt),/unique portable move parent receipt addition/);
});
test('portable Basic publication inverse refuses weakened deletion sharing',()=>{
 const guard=bracedBlock(native,'  static SafeFileHandle OpenPortableBasicGuard(');
 const changed=guard.replace('0x001001a0u,3','0x001001a0u,7');
 assert.notEqual(changed,guard);
 assert.throws(()=>removePortableBasicPublication(native.replace(guard,changed)),/reviewed portable Basic guard open/);
});
test('P1 inverse recovers pre-P1 native bytes and refuses a changed guard or dispatch',()=>{
 const beforeP1=removeCommittedSourceRetirement(removeQualifiedFlushAnchors(native));
 assert.equal(sha(beforeP1),'4d5e5f4cb4be6605caace85b18d1b40ebb9507ce0469eb9d1620ac561dd06f34','complete native payload in 9a9cf068');
 const qualifiedBaseline=removeQualifiedFlushAnchors(native);
 const altered=qualifiedBaseline.replace('if(committedSource)Verify(false,true);','if(committedSource)Verify(false,false);');
 assert.notEqual(altered,qualifiedBaseline);
 assert.throws(()=>removeCommittedSourceRetirement(altered),/reviewed committed-source retirement method/);
 const dispatch=qualifiedBaseline.replace('result=RetirePortableStage(args,true);','result=RetirePortableStage(args,false);');
 assert.notEqual(dispatch,qualifiedBaseline);
 assert.throws(()=>removeCommittedSourceRetirement(dispatch),/unique committed-source retirement change/);
});
test('portable stage retirement inverse refuses drift in the reviewed method and dispatch',()=>{
 const previous=removeCommittedSourceRetirement(removeQualifiedFlushAnchors(native));
 const marker='  static object RetirePortableStage(Dictionary<string,object> args)';
 const retirement=bracedBlock(previous,marker);
 const changed=retirement.replace('parent==null','parent!=null');
 assert.notEqual(changed,retirement);
 assert.throws(()=>removePortableStageRetirement(previous.replace(retirement,changed)),/reviewed portable-stage retirement method/);
 assert.throws(()=>removePortableStageRetirement(previous+'\n'+retirement),/unique portable-stage retirement method/);
 assert.throws(()=>removePortableStageRetirement(previous.replace('result=RetirePortableStage(args);','result=Capture(args);')),/unique portable-stage retirement addition/);
});
test('qualification remains after original typed DOS root, volume, identity, role and ordinal admission',()=>{const binding=method.slice(0,method.indexOf('// Ordinary directory durability'));assert.equal(binding,before.method.slice(0,before.method.indexOf('// Ordinary directory durability')));for(const text of ["root.Length<3 || root.Length>32763","!Char.IsLetter(root[0]) || root[1]!=':' || root[2]!='\\\\'",'System.IO.Path.GetFullPath(root),root,StringComparison.OrdinalIgnoreCase','^[a-f0-9]{24}$','volume.Length<1 || volume.Length>128','role!="external-parent" && role!="new-target-ancestor"','ordinal<0 || ordinal>=10000'])assert.ok(binding.includes(text),text);assert.ok(binding.indexOf('Reject("bound_flush_binding")')<method.indexOf(qualified));assert.equal(binding.includes('NativePath('),false,'namespace conversion cannot precede admission');});
test('external namespace and relative forms still fail the unchanged initial DOS shape; no permissive branch is added',()=>{const originalShape=root=>root.length>=3&&root.length<=32763&&/\p{L}/u.test(root[0])&&root[1]===':'&&root[2]==='\\';for(const invalid of ['\\\\?\\C:\\fresh','\\\\?\\UNC\\host\\share','\\\\.\\C:','\\??\\C:\\fresh','\\\\host\\share','C:relative','C:/fresh','relative','', 'C:\\'+'a'.repeat(32761)])assert.equal(originalShape(invalid),false);assert.throws(()=>constructionGuard(method.replace("root[2]!='\\\\'","false")),/original bindings/);assert.equal(helper,before.helper,'existing generic helper is not widened by this fix');});
test('pure UTF16 namespace construction retains every admitted DOS character and full length, including deep controls',()=>{assert.ok(helper.includes('return path.StartsWith(@"\\\\",StringComparison.Ordinal)?@"\\\\?\\UNC\\"+path.Substring(2):@"\\\\?\\"+path;'));for(const length of [3,240,260,271,355,32763]){const root='C:\\'+'a'.repeat(length-3),win32='\\\\?\\'+root;assert.equal(root.length,length);assert.equal(win32.length,length+4);assert.equal(win32.slice(4),root);assert.equal(win32.startsWith('\\\\?\\C:\\'),true);}const root='C:\\fresh\\文件😀';assert.equal(('\\\\?\\'+root).slice(4),root);assert.equal(('\\\\?\\'+root).length,root.length+4);});
test('held handle physical checks bracket the real flush and original DOS receipt is unchanged',()=>{const checks=method.split('CheckBoundFlushDirectory(handle,root,id,volume)').length-1;assert.equal(checks,2);assert.ok(method.includes('CheckBoundFlushDirectory(handle,root,id,volume);Step="bound-directory-flush";Check(FlushFileBuffers(handle));CheckBoundFlushDirectory(handle,root,id,volume);'));assert.ok(method.includes('if(handle.IsInvalid)throw new Win32Exception(Marshal.GetLastWin32Error());'));assert.ok(method.includes('{"root",root},{"id",id},{"volume",volume},{"role",role},{"ordinal",ordinal},{"flushed",true}'));const physical=sliceBlock(native,'  static void CheckBoundFlushDirectory(','  static object FlushStoreDirectoryBound(');assert.ok(physical.includes('PathOf(handle),@"\\\\?\\"+root'));assert.ok(physical.includes('Id(handle),id'));assert.ok(physical.includes('VolumeOf(handle),volume'));assert.equal(method.includes('GetFullPath(NativePath'),false);});
