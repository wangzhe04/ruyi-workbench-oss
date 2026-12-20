'use strict';
// Four fixed synthetic display messages. Exercise each side of each equal-length pair.
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');
const { releaseEnvironment } = require('../lib/release-checks');

const hash = data => crypto.createHash('sha256').update(data).digest('hex');
const pairs = [{ kind: 'PIN', values: ['2718', '3141'] }, { kind: 'name', values: ['林舟', '周岚'] }];
const envelope = /^message:v2:[a-f0-9]{32}\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;

async function main() {
  const artifactRoot = fs.realpathSync(process.argv[2]);
  const temp = fs.realpathSync.native(os.tmpdir());
  const sandbox = fs.mkdtempSync(path.join(temp, 'ruyi-sr6-pairs-'));
  try {
    const data = path.join(sandbox, 'data');
    fs.mkdirSync(data);
    Object.assign(process.env, releaseEnvironment(path.join(sandbox, 'home'), data), { RUYI_DISABLE_SEMANTIC: '1' });
    fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify({
      configSchema: 14, permissionMode: 'bypass', runtimeObservationReducerV1: true,
      runtimeObservationRecallV1: true, autoImportClaudeCodeMcp: false, workDataEncryptionV1: false
    }));
    const entry = path.join(artifactRoot, 'app/server.js');
    const source = fs.readFileSync(entry);
    const mod = new Module(entry, module);
    mod.filename = entry;
    mod.paths = Module._nodeModulePaths(path.dirname(entry));
    mod._compile(source.toString('utf8') + '\nmodule.exports.sr6 = { PrivacyGateway, SessionFullTextHooks, turnSettlers };', entry);
    const srv = mod.exports;
    const { PrivacyGateway, SessionFullTextHooks, turnSettlers } = srv.sr6;
    await srv.mutateConfig(current => Object.assign(current, {
      credentialEncryptionV1: true, privacyModeV1: 'enhanced',
      privacyRulesV1: pairs.flatMap(pair => pair.values.map((value, index) => ({
        id: 'sr6-' + pair.kind.toLowerCase() + '-' + index, kind: 'literal', category: 'INTERNAL', value
      })))
    }));
    const config = await srv.readConfig();
    assert.equal(config.workDataEncryptionV1, false);
    const cases = [];
    for (const { kind, values } of pairs) {
      assert.equal(values[0].length, values[1].length);
      const content = value => 'publicneedle The protected ' + kind + ' is ' + value + '; End.';
      const message = value => ({ id: 'sr6-known-row', role: 'user', turnSeq: 1, content: content(value) });
      const privateDigests = values.flatMap(value => [hash(content(value)), hash(JSON.stringify(message(value)))]);
      for (const [index, value] of values.entries()) {
        const session = await srv.createSession({ title: 'Synthetic ' + kind + ' fixture', cwd: data });
        session.turnSeq = 2;
        session.messages = [message(value)];
        await srv.saveSession(session);
        const ctx = { session, sessionId: session.id, mainTurn: true };
        turnSettlers.set(session.id, { cancelRequested: false });
        try {
          await PrivacyGateway.run(session.id, config, async () => {
            const query = () => srv.toolCall('observation_recall', { query: 'publicneedle' }, ctx);
            const outbound = await PrivacyGateway.modelToolResult(await query());
            const hit = outbound.candidates?.find(row => row.kind === 'message');
            assert.equal(outbound.ok, true);
            assert.match(hit?.messageRef || '', envelope);
            assert.ok(hit.snippet.includes('[[RUYI_PVT:'));
            const another = (await query()).candidates.find(row => row.kind === 'message');
            assert.match(another.messageRef, envelope);
            assert.notEqual(another.messageRef, hit.messageRef, 'repeated issuance must freshly seal the same row');
            const page = await PrivacyGateway.modelToolResult(await srv.toolCall('observation_recall', { messageRef: hit.messageRef }, ctx));
            assert.equal(page.ok, true);
            assert.ok(page.content.includes('[[RUYI_PVT:') && page.content.includes('End.'));
            const threads = await SessionFullTextHooks.withModel(ctx, 'threads_search', null, async () =>
              SessionFullTextHooks.finish(await SessionFullTextHooks.search('publicneedle', 20)));
            const searchHit = threads.results.find(row => row.reference?.sessionId === session.id && row.reference?.messageId === 'sr6-known-row');
            assert.ok(searchHit?.snippet.includes('publicneedle'));
            assert.ok(!Object.hasOwn(searchHit.reference, 'contentRevision'));
            const serialized = JSON.stringify([outbound, page, searchHit]);
            for (const digest of privateDigests) assert.ok(!serialized.includes(digest) && !serialized.includes(digest.slice(0, 16)), 'source digest in published DTO');
            const visibleText = [hit.snippet, page.content, searchHit.snippet]
              .map(text => text.replace(/\[\[RUYI_PVT:[A-Z_]+:[a-f0-9]{32}\]\]/g, '[alias]'));
            for (const secret of values) assert.ok(!visibleText.some(text => text.includes(secret)), 'raw value in displayed text');
            const signal = AbortSignal.abort();
            await assert.rejects(srv.toolCall('observation_recall', {messageRef:hit.messageRef}, {...ctx,signal}), {code:'observation_recall.scope_changed'});
            cases.push({kind, fixture: index + 1, valueLength: value.length, sealedReference: true, freshCiphertext: true,
              projectedMessageQuery: true, projectedReadback: true, projectedSessionSearch: true, cancelledReadDenied:true, candidateDigestMatches: 0});
          });
        } finally { turnSettlers.delete(session.id); }
      }
    }
    console.log(JSON.stringify({status:'PASS', realPrivacyGateway:true, workDataEncryption:false, cases,
      serverSha256:hash(source), nodeSha256:hash(fs.readFileSync(process.execPath))}));
  } finally {
    assert.equal(path.dirname(sandbox), temp);
    fs.rmSync(sandbox, { recursive:true, force:true });
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
