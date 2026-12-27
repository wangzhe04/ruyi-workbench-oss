'use strict';
// 165 point 153: "ignore" was pressed by mistake. "Remember it after all" was answered with "already reviewed", and no card came. The same after a card had only been
// pushed aside by a newer one, which the person never decided about.
require('../lib/self-isolate-home');
const { test } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-after-all-'));
Object.assign(process.env, { RUYI_HOME: root, WIN_CLAUDE_WORKBENCH_HOME: root, WCW_TEST_NO_NET_ANCHORS: '1' });
const { loadServerInternals } = require('../lib/server-internals');
const app = loadServerInternals(['createSession', 'loadSession', 'mutateSession', 'proposeWorkbenchMemory', 'decideMemoryProposal', 'findMemoryProposalDuplicate', 'readConfig']);
const note = (name, body) => ({ name, description: 'when a weekly report is written: ' + name, type: 'preference', scope: 'project', reason: 'asked for', body });
const TABLE = note('Three columns', 'Weekly reports have a table with three columns.'), MAIL = note('Mail to Anna', 'The finished letter goes to Anna every Friday at noon.');

test('153: what the person asks for in words gets its card again; what was only pushed aside was never decided', async () => {
  const { id } = await app.createSession({ title: 't', cwd: root }); let turn = 0;
  const propose = async (words, what) => {
    await app.mutateSession(id, fresh => { fresh.turnSeq = ++turn; fresh.messages.push({ role: 'user', content: words, turnSeq: turn }, { role: 'assistant', content: 'Yes.', turnSeq: turn }); }, { writer: 'test' });
    return app.proposeWorkbenchMemory(what, { sessionId: id, session: await app.loadSession(id), config: await app.readConfig(), workingDir: root, turnSeq: turn });
  };
  const first = await propose('Weekly reports: three columns, please.', TABLE); assert.equal(first.ok, true, JSON.stringify(first));
  assert.equal((await app.decideMemoryProposal(id, first.proposalId, 'dismissed')).ok, true);
  assert.equal((await propose('And the next report?', TABLE)).ok, false, 'ignored: it does not come back by itself');
  const again = await propose('记住三列表格这件事吧。', TABLE); assert.equal(again.ok, true, JSON.stringify(again));
  // A card that the check at the end of a turn had made on its own is pushed aside by a newer one. Nobody decided about it.
  const seen = status => app.findMemoryProposalDuplicate(MAIL, [], { history: [{ semanticKey: 'x', summary: MAIL.name + ' ' + MAIL.description, status }] });
  assert.deepEqual([seen('dismissed'), seen('superseded')], [{ reviewed: true }, null]);
});
