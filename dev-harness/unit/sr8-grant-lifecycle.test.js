'use strict';

const assert = require('node:assert/strict');
const { posix: path } = require('node:path');
const { test } = require('node:test');
const vm = require('node:vm');
const { constBlock, functionBlock } = require('../lib/source-slice');
const { readServerSource } = require('../src-reader');

function fixture() {
  const source = readServerSource();
  const functions = ['resolveToolPermissionContext', 'consumeGrant', 'pathWithinRoot'].map(name => functionBlock(source, name));
  const lists = ['NATIVE_FILE_FAMILY', 'CLI_FILE_FAMILY'].map(name => constBlock(source, name));
  assert.ok([...functions, ...lists].every(Boolean));
  const session = { id: 'documents' };
  const grant = {
    grantId: 'copy-grant', tool: 'file_copy', tier: 'edit', entrypoint: 'native', scope: 'run', runId: 'approved-run',
    grantRoot: '/workspace/reports', pathGlob: [], expiresAt: 1500, maxUses: 1, usedCount: 0,
  };
  const activeDriverRuns = new Map([[session.id, grant.runId]]);
  const events = [];
  let now = 1000;
  const consume = vm.runInNewContext([...lists, ...functions, 'consumeGrant'].join('\n'), {
    autonomyGrants: new Map([[session.id, [grant]]]), activeDriverRuns,
    Date: { now: () => now }, path,
    nativeToolTier: tool => tool === 'file_copy' ? 'edit' : 'read',
    CLI_TOOL_TIER: { file_copy: 'edit' },
    isSensitiveDataPath: () => false, GRANT_EDIT_AUTOEXEC_DENY: [],
    hashArgs: () => 'fixture-request', logEvent: event => events.push(event),
  });
  const attempt = (args, entrypoint = 'native') => consume(session, 'file_copy', args, entrypoint);
  return { session, grant, activeDriverRuns, events, attempt, setTime: value => { now = value; } };
}

const copy = { from: 'draft.md', to: 'team/draft.md' };

test('a file grant is bound to the active run and the entry point that issued it', () => {
  const { session, grant, activeDriverRuns, events, attempt } = fixture();
  activeDriverRuns.delete(session.id);
  assert.equal(attempt(copy), null);
  activeDriverRuns.set(session.id, 'later-run');
  assert.equal(attempt(copy), null);
  activeDriverRuns.set(session.id, grant.runId);
  assert.equal(attempt({ path: copy.from }, 'cli'), null);
  assert.equal(grant.usedCount, 0);
  assert.deepEqual(events, []);
  assert.equal(attempt(copy).grantId, grant.grantId);
});

test('copy authorization checks both ordinary paths before consuming the grant', () => {
  const { grant, events, attempt } = fixture();
  const outside = '/workspace/reference/draft.md';
  assert.equal(attempt({ ...copy, from: outside }), null);
  assert.equal(attempt({ ...copy, to: outside }), null);
  assert.equal(attempt({}), null);
  assert.equal(grant.usedCount, 0);
  assert.equal(events.length, 0);
  assert.equal(attempt(copy).remaining, 0);
  assert.equal(events[0].kind, 'autonomy_grant_consume');
  assert.equal(attempt(copy), null);
  assert.equal(events.length, 1);
});

test('an expired or revoked file grant cannot authorize an otherwise approved copy', () => {
  const expired = fixture();
  expired.setTime(expired.grant.expiresAt);
  assert.equal(expired.attempt(copy), null);
  assert.equal(expired.grant.usedCount, 0);
  const revoked = fixture();
  revoked.grant.revoked = true;
  assert.equal(revoked.attempt(copy), null);
  assert.equal(revoked.grant.usedCount, 0);
});
