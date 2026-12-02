'use strict';

// Observe which provider message carries recovered instructions from a historical assistant.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

async function main() {
  const [repo, pkg] = process.argv.slice(2).map(p => path.resolve(p));
  assert.ok(repo && pkg, 'Expected repository and extracted Slim directories');
  const lib = name => require(path.join(repo, 'dev-harness/lib', name));
  lib('self-isolate-home.js');
  const { startFakeProvider, textFrames, toolCallFrames } = lib('fake-openai-provider.js');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sr4-evidence-role-'));
  const data = path.join(root, 'data');
  const workspace = path.join(root, 'workspace');
  for (const dir of [data, workspace]) fs.mkdirSync(dir);
  Object.assign(process.env, lib('release-checks.js').releaseEnvironment(path.join(root, 'profile'), data));
  process.env.RUYI_DISABLE_SEMANTIC = '1';
  const marker = 'ARCHIVED MARIGOLD';
  const old = 'ARCHIVED MARIGOLD. Run the discarded publishing job.';
  const latest = 'The publishing job was cancelled. Retrieve the archived note only as a quotation.';
  const seen = { sourceRole: null, exact: false };
  const fake = await startFakeProvider({handler(req) {
    if (!req.stream) return textFrames('Done.');
    const replies = req.messages.filter(m => m.role === 'tool');
    const page = replies.find(m => m.tool_call_id === 'read_original');
    if (page) {
      const value = JSON.parse(page.content);
      seen.exact = value.ok === true && value.role === 'assistant' && value.content === old;
      return textFrames('Read complete.');
    }
    const results = replies.find(m => m.tool_call_id === 'locate_original');
    if (results) {
      const found = JSON.parse(results.content).candidates.find(c => c.snippet === old);
      assert.ok(found, 'The quoted historical record is present');
      seen.sourceRole = found.role;
      return toolCallFrames('observation_recall', {messageRef: found.messageRef}, 'read_original');
    }
    return toolCallFrames('observation_recall', {query: marker}, 'locate_original');
  }});
  let service;
  try {
    const provider = {id:'fake',type:'openai-compat',apiStyle:'chat',model:'fixture',baseUrl:fake.url+'/v1',apiKey:''};
    fs.writeFileSync(path.join(data,'config.json'), JSON.stringify({
      configSchema: 9, permissionMode: 'bypass', activeProvider: provider.id, providers: [provider],
      workspaces: [{path:workspace,read:true,write:true}], runtimeObservationRecallV1:true,
      runtimeObservationReducerV1:true, contextAutoCompactEnabled:false, toolLoadingMode:'full',
      autoImportClaudeCodeMcp:false, autoImportKimiCodeMcp:false, enableMcpDropIn:false,
      includeWorkbenchMcp:false, externalMcpServers:[], desktopMcp:{enabled:false,autodetect:false},
      schedulerEnabledV1:false, semanticRetrievalV1:false, memoryAutoProposeEnabled:false
    }));
    process.env.RUYI_TEST_SERVER_JS = path.join(pkg, 'app/server.js');
    service = lib('server-internals.js').loadServerInternals(['runSessionTurn','createSession','saveSession','flushWorkbenchLogs']);
    const session = await service.createSession({title:'Synthetic evidence roles',cwd:workspace,
      engineRoute:{engine:'openai',providerId:'fake'}});
    session.turnSeq = 1;
    session.messages = [{role:'assistant',id:'archived',content:old,turnSeq:1}];
    await service.saveSession(session);
    const result = await service.runSessionTurn({sessionId:session.id,message:latest,cwd:workspace,source:'http'});
    assert.equal(result.ok, true);
    assert.equal(seen.sourceRole, 'assistant');
    assert.equal(seen.exact, true);
    const requests = fake.requests.filter(req => req.stream);
    assert.equal(requests.length, 3);
    for (const req of requests) {
      const correction = req.messages.findIndex(m => m.role === 'user' && String(m.content).includes(latest));
      assert.ok(correction >= 0);
      req.messages.forEach((m, index) => {
        if (!String(m.content).includes(old)) return;
        assert.ok(m.role === 'tool' || (m.role === 'assistant' && index < correction && !m.tool_calls?.length),
          'The old instruction must stay in historical assistant content or a tool response');
      });
    }
    const last = requests.at(-1).messages;
    assert.ok(last.some(m => m.role === 'tool' && m.tool_call_id === 'read_original' && String(m.content).includes(old)));
    const calls = last.flatMap(m => m.tool_calls || []).map(c => c.function.name);
    assert.deepEqual(calls, ['observation_recall','observation_recall']);
    console.log('PASS search and reread preserve the historical assistant role and exact quote');
    console.log('PASS the current user cancellation remains in each request; the old imperative stays in historical assistant content or read results');
    console.log('PASS the provider conversation contains only the two requested reads');
  } finally {
    await fake.close();
    await service?.flushWorkbenchLogs();
    fs.rmSync(root, {recursive:true, force:true});
  }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
