'use strict';
// One Windows entry point. Each case runs in its own process against one extracted package.
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const cp = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { parseArgs } = require('node:util');
const archive = require('../lib/research-archive');
const { releaseEnvironment } = require('../lib/release-checks');
const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const fileHash = name => hash(fs.readFileSync(name));
const harness = path.resolve(__dirname, '..');
const archivedPath = 'dev-harness/semantic/reference-egress.cjs';
const archivedSha256 = '23c452f79d977ab4f51e082caa98449a5701d21ff9d1d5631b54034181377b86';
const fixtures = [
  'free-port.js', 'observation-messages.e2e.js', 'observation-query.e2e.js', 'observation-full-restore.e2e.js',
  'semantic/sr6-projected-references.cjs', 'semantic/sr6-compaction-egress.cjs', 'unit/observation-ref-vault-persistence.test.js',
  ...['fake-openai-provider.js','self-isolate-home.js','fixture-home.js','source-slice.js','release-checks.js','kill-own-tree.js',
    'harness.js','privacy-test-fixture.js','observation-ref-vault-fixture.cjs'].map(name => 'lib/' + name)
];
const opts = parseArgs({ options: { package: {type:'string'}, out: {type:'string'} } }).values;
assert.ok(opts.package && opts.out, 'provide --package <unpacked root> --out <new directory>');
assert.equal(process.platform, 'win32');
const pkg = fs.realpathSync.native(opts.package), out = path.resolve(opts.out);
const node = path.join(pkg, 'runtime/node/node.exe');
assert.equal(fs.realpathSync.native(process.execPath).toLowerCase(), fs.realpathSync.native(node).toLowerCase());
fs.mkdirSync(out);
const outputs = [];
const temporaryParent = fs.realpathSync.native(os.tmpdir());
const sandbox = fs.mkdtempSync(path.join(temporaryParent, 'ruyi-sr6-privacy-'));
const mounted = path.join(sandbox, 'ruyi-workbench');
const stage = path.join(sandbox, 'dev-harness');
const record = {schema:1, startedAt:new Date().toISOString(), node:process.version,
  serverSha256:fileHash(path.join(pkg,'app/server.js')), nodeSha256:fileHash(node),
  osRelease:os.release(), archivedProviderFixtureSha256:archivedSha256, inputs:{}, outputs};
const restoreFlags = ['masterPreserved','instancePreserved','vaultMasterAndInstancePreserved','ownerProofBytesPreserved',
  'freshProcessQueryAndRead','preBackupMessageRefFreshProcessProtectedRead','restoredReferenceRejectsCrossSessionRewindSourceChange',
  'originalRefReadAfterRestoringOriginalMessage','secondRestartQueryAndRead'];
function checkedOutput(name,text) {
  if(name==='observations'||name==='messages'){
    const expected=name==='observations'?['real compaction emits only sealed snapshot references','existing legacy rawRef remains readable without repeating its digest',
      'cancellation during encoding blocks disclosure','OBSERVATION QUERY E2E: ALL PASS']:
      ['tampered encrypted message reference is rejected','rewritten source invalidates reference','actual model boundary accepts source-proven paged content','OBSERVATION MESSAGES E2E: ALL PASS'];
    return !/^(?:SKIP|FAIL)\b/m.test(text) && expected.every(marker=>text.includes(marker));
  }
  if(name==='vault')return ['tests 4','pass 4','fail 0','skipped 0','cancelled 0'].every(marker=>text.includes('# '+marker+'\n'));
  const value=JSON.parse(text);
  if(value.status!=='PASS')return false;
  if(name==='compaction-egress')return value.httpStatus===200 && value.level===2 && value.mode==='summary' && value.calls?.length>0
    && value.calls.every(call=>call.summary===true&&call.publicControl===true&&call.alias===true&&call.rawValue===false&&call.legacyRef===false);
  if(name==='projected-pairs')return value.serverSha256===record.serverSha256 && value.nodeSha256===record.nodeSha256 &&
    value.realPrivacyGateway===true && value.workDataEncryption===false && value.cases?.length===4 &&
    ['PIN','name'].every(kind=>[1,2].every(fixture=>value.cases.some(row=>row.kind===kind&&row.fixture===fixture&&
      row.valueLength===(kind==='PIN'?4:2)&&row.candidateDigestMatches===0&&['sealedReference','freshCiphertext','projectedMessageQuery','projectedReadback','projectedSessionSearch','cancelledReadDenied'].every(key=>row[key]===true))));
  if(name.startsWith('provider-'))return value.shape===name.slice(9) && value.sourceBindings?.['server.js']===record.serverSha256 &&
    value.transport?.status===200 && value.providerCalls===(name==='provider-message-query'?3:2) &&
    value.checks?.length>=12 && value.checks.every(check=>check.passed===true);
  return restoreFlags.every(flag=>value[flag]===true) && value.observedRejections?.sourceRewrite==='observation_recall.source_changed' &&
    value.observedRejections?.crossSession==='observation_recall.invalid_ref' && value.observedRejections?.rewind==='observation_recall.source_unavailable' &&
    (name==='native-restore'?value.protector==='Windows DPAPI CurrentUser'&&value.serverSha256===record.serverSha256&&value.nodeSha256===record.nodeSha256:
      name==='synthetic-restore'&&value.protectorChanged===true&&value.oldProtectorRefused===true);
}
function run(name, args, { native = false, json = false, provider = false } = {}) {
  const env = releaseEnvironment(path.join(sandbox, 'profiles', name), path.join(sandbox, 'data', name));
  delete env.RUYI_SR6_NATIVE_PACKAGE;
  if (native) env.RUYI_SR6_NATIVE_PACKAGE = pkg;
  const processResult = cp.spawnSync(node, args, { cwd:sandbox, env, encoding:'utf8', windowsHide:true, maxBuffer:8*1024*1024 });
  const file = name + (json || provider ? '.json' : '.log');
  const passed = processResult.status === 0 && !processResult.error;
  if (!provider || !fs.existsSync(path.join(out, file))) {
    const data = json && passed ? JSON.stringify(JSON.parse(processResult.stdout), null, 2) + '\n'
      : (processResult.stdout || '') + (processResult.stderr || '') + (processResult.error?.message || '');
    fs.writeFileSync(path.join(out,file), data, {flag:'wx'});
  }
  const row = { file, passed, exitCode:processResult.status, sha256:fileHash(path.join(out,file)) };
  if(passed) row.passed = checkedOutput(name,fs.readFileSync(path.join(out,file),'utf8').replace(/\r\n/g,'\n'));
  outputs.push(row);
  console.log((row.passed?'PASS ':'FAIL ') + name);
}
try {
  for (const relative of fixtures) {
    const target = path.join(stage, relative);
    fs.mkdirSync(path.dirname(target), {recursive:true});
    fs.copyFileSync(path.join(harness, relative),target);
    record.inputs[relative] = fileHash(target);
  }
  const packed = fs.readFileSync(path.join(harness,'archive/semantic-research-d5d3caff.tar.gz'));
  const member = archive.readTar(archive.gunzip(packed)).find(entry => entry.path === archivedPath);
  assert.equal(hash(member.bytes), archivedSha256);
  fs.writeFileSync(path.join(sandbox,archivedPath), member.bytes);
  fs.symlinkSync(pkg, mounted, 'junction');
  run('projected-pairs',[path.join(stage,'semantic/sr6-projected-references.cjs'),pkg],{json:true});
  run('compaction-egress',[path.join(stage,'semantic/sr6-compaction-egress.cjs'),pkg],{json:true});
  for (const shape of ['message-query', 'text-reducer', 'json-reducer', 'tool-replay']) {
    const name = 'provider-' + shape;
    run(name,[path.join(sandbox,archivedPath),path.join(out,name+'.json'),shape],{provider:true});
  }
  run('observations',[path.join(stage,'observation-query.e2e.js')]);
  run('messages',[path.join(stage,'observation-messages.e2e.js')]);
  run('vault',['--test','--test-reporter=tap',path.join(stage,'unit/observation-ref-vault-persistence.test.js')]);
  run('synthetic-restore',[path.join(stage,'observation-full-restore.e2e.js')],{json:true});
  run('native-restore',[path.join(stage,'observation-full-restore.e2e.js')],{json:true,native:true});
  assert.equal(fileHash(path.join(pkg,'app/server.js')), record.serverSha256);
  assert.equal(fileHash(node), record.nodeSha256);
  record.passed = outputs.length === 11 && outputs.every(row => row.passed);
  if (!record.passed) process.exitCode = 1;
} finally {
  record.finishedAt = new Date().toISOString();
  fs.writeFileSync(path.join(out,'run.json'),JSON.stringify(record,null,2)+'\n',{flag:'wx'});
  // The junction points at the package, outside the scratch root. Unlink before sweeping.
  if (fs.existsSync(mounted)) {
    assert.ok(fs.lstatSync(mounted).isSymbolicLink());
    assert.equal(fs.realpathSync.native(mounted),pkg);
    fs.unlinkSync(mounted);
  }
  assert.equal(path.dirname(sandbox),temporaryParent);
  fs.rmSync(sandbox,{recursive:true,force:true,maxRetries:3,retryDelay:200});
}
