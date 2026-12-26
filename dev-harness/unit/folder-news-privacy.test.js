'use strict';
// The line about changed files, with the privacy protection really on: a message or a word put in midway may hold a number that the
// thread has not seen before. The turn goes on, the line is told, and the number does not leave the computer.
const { test, after } = require('node:test'), assert = require('node:assert/strict'), path = require('node:path');
const { startFakeProvider, textFrames, toolCallFrames } = require('../lib/fake-openai-provider');
const lab = require('../lib/folder-turns').openFolderTurns({ more: ['ThreadWorkspace', 'createSession', 'runSessionTurn', 'mutateConfig', 'steerSessionCore'] }), { I, folder, write } = lab, T = I.ThreadWorkspace;
after(() => lab.close());
const NEEDS = { skip: process.platform !== 'win32' && 'the protected values are kept with the vault of Windows' };
const NEWS = 'other conversations have just changed in this folder';

async function thread(name, answer) {
  const cwd = folder(name), requests = [], beside = { id: 'sess_beside_' + name, cwd, createdAt: 'x' }; write(cwd, 'a.txt', 'nothing');
  await T.hear(beside, cwd);
  const x = { requests, stores: file => T.noteFiles(beside.id, [{ file: path.join(cwd, file), op: 'modify' }]), read: n => toolCallFrames('file_read', { path: path.join(cwd, 'a.txt') }, 'c' + n) };
  x.fake = await startFakeProvider({ handler: async req => req.tools?.length ? answer(requests.push(JSON.stringify(req.body)), x) : textFrames('ok') });
  after(() => x.fake.close().catch(() => {}));   // also when something fails before the test has it
  await I.mutateConfig(config => Object.assign(config, { privacyModeV1: 'enhanced', credentialEncryptionV1: true, includeWorkbenchMcp: false, autoImportClaudeCodeMcp: false, externalMcpServers: [], desktopMcp: { enabled: false, autodetect: false },
    providers: [{ id: 'fake', label: 'Fake', type: 'openai-compat', baseUrl: x.fake.url, apiKey: 'fixture-key-7261', model: 'fake-model', contextWindow: 200000, enabled: true }], activeProvider: 'fake' }));
  const session = await I.createSession({ cwd }); x.id = session.id;
  await T.hear({ id: session.id, cwd, createdAt: session.createdAt }, cwd);
  x.says = async message => { await I.runSessionTurn({ sessionId: session.id, message, cwd, onEvent() {} }); return (await I.loadSession(session.id)).messages.at(-1).content; };
  return x;
}

test('[1] a message with a new number while a line waits: the model is asked, with the line and without the number', NEEDS, async () => {
  const x = await thread('message', () => textFrames('finished'));
  try {
    x.stores('one.js');
    assert.equal(await x.says('Call 13812345678 for me.'), 'finished');
    assert.equal(x.requests.length, 1); assert.ok(x.requests[0].includes(NEWS) && x.requests[0].includes('one.js'));
    assert.ok(!x.requests[0].includes('13812345678'));
  } finally { await x.fake.close(); }
});

test('[2] a word with a new number put into a running turn while another thread stores: the turn goes on to its end', NEEDS, async () => {
  let put;
  const x = await thread('word', async (n, self) => {
    if (n === 3) { self.stores('two.js'); put = await I.steerSessionCore({ sessionId: self.id, text: 'The number is 13912345679, use it.' }); }
    return n < 4 ? self.read(n) : textFrames('finished');
  });
  try {
    assert.equal(await x.says('Read a few times.'), 'finished');
    assert.ok(put?.kind); assert.equal(x.requests.length, 4); assert.ok(x.requests[3].includes('two.js') && x.requests[3].includes('The number is'));
    assert.ok(x.requests.every(body => !body.includes('13912345679')));
  } finally { await x.fake.close(); }
});
