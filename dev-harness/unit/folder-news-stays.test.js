'use strict';
// The line about files that another thread changed (plan 171, 说1) in whole turns with a Claude model through the Anthropic protocol. The line stays with
// the message it was first sent with. So each request begins with exactly the one before, and the model keeps its earlier thinking: when the beginning
// changes, Ruyi has to drop all of it (09). And with Claude Code: a line counts as told when the program has answered something.
// A scripted provider and a scripted program, the real turn; no service. What the line says: folder-news.test.js.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const { startFakeAnthropic, messageEvents } = require('../lib/fake-anthropic-provider');
const lab = require('../lib/folder-turns').openFolderTurns({ more: ['ThreadWorkspace', 'createSession', 'runSessionTurn', 'steerSessionCore'] }), { I, folder, write } = lab, T = I.ThreadWorkspace;
after(() => lab.close());
const configure = more => { const file = path.join(lab.root, 'data', 'config.json'); fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(fs.readFileSync(file, 'utf8')), privacyModeV1: 'off', includeWorkbenchMcp: false, autoImportClaudeCodeMcp: false, externalMcpServers: [], desktopMcp: { enabled: false, autodetect: false }, semanticRetrievalV1: false, ...more })); I.__eval('invalidateConfigReads()'); };
const NEWS = /other conversations have just changed in this folder/, clean = value => JSON.parse(JSON.stringify(value, (key, row) => key === 'cache_control' ? undefined : row));

test('each request begins with exactly the one before, the line stays in it, and the thinking goes on being sent, also in the next turn', async () => {
  const cwd = folder('stays'), requests = []; write(cwd, 'a.txt', 'a'); await T.hear({ id: 'sess_neighbour', cwd, createdAt: 'x' }, cwd);
  const neighbour = name => T.noteFiles('sess_neighbour', [{ file: path.join(cwd, name), op: 'modify' }]);
  const fake = await startFakeAnthropic({ handler(req) {
    if (!req.tools?.length) return 'ok';   // a title is asked for
    const n = requests.push(clean(req.body)); if (n === 1) neighbour('one.js'); if (n === 3) neighbour('two.js'); if (n === 5) neighbour('three.js');
    return messageEvents(n % 5 === 0 ? { thinking: 'T' + n, signature: 'S' + n, text: 'done' } : { thinking: 'T' + n, signature: 'S' + n, toolUses: [{ id: 'toolu_' + n, name: 'file_read', input: { path: path.join(cwd, 'a.txt') } }] });
  } });
  try {
    configure({ providers: [{ id: 'claude', label: 'Claude', type: 'openai-compat', apiStyle: 'anthropic', baseUrl: fake.url + '/anthropic', apiKey: 'fixture', model: 'claude-opus-5-5', enabled: true }], activeProvider: 'claude' });
    // What this computer can do stands in the beginning, too. On a slow one a second look in the middle finds something the first had given up on.
    await I.__eval('getCapabilities(null, true).then(value => { _capCache = { value, at: Date.now(), ttl: 3600000 }; })');
    const session = await I.createSession({ cwd }), turn = message => I.runSessionTurn({ sessionId: session.id, message, cwd, onEvent() {} });
    await turn('Read a.txt a few times.'); assert.equal(requests.length, 5); await turn('Once more.'); assert.equal(requests.length, 10, 'and the second turn');
    for (const [i, body] of requests.entries()) if (i) {
      assert.deepEqual(body.system, requests[i - 1].system, 'the instructions of request ' + (i + 1)); assert.deepEqual(body.tools.map(tool => tool.name), requests[i - 1].tools.map(tool => tool.name), 'the tools of request ' + (i + 1));
      assert.deepEqual(body.messages.slice(0, requests[i - 1].messages.length), requests[i - 1].messages, 'request ' + (i + 1));
    }
    const lines = body => body.messages.flatMap(message => message.content).map(block => typeof block.content === 'string' ? block.content : block.text || '').filter(text => NEWS.test(text)).map(text => text.match(/"path":"(\w+)\.js"/)[1]);
    assert.deepEqual(requests.map(body => lines(body).join()), ['', 'one', 'one', 'one,two', 'one,two', ...Array(5).fill('one,two,three')], 'each line once, and it stays');
    assert.deepEqual(requests.map(body => body.messages.flatMap(message => message.content).filter(block => block.type === 'thinking').length), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    const stored = (await I.loadSession(session.id)); assert.equal(stored.messages.some(message => NEWS.test(message.content)), false, 'the page shows nothing of it'); assert.equal(stored.providerHistory.some(row => NEWS.test(String(row.content))), false, 'the results of the tools are stored as they were');
  } finally { await fake.close(); }
});

test('Claude Code: a program that ended before it said anything has read nothing, so the next message brings the line again; then it is through', async () => {
  const cwd = folder('program'), fake = path.join(lab.root, 'claude.cjs'), mode = path.join(lab.root, 'mode'), said = path.join(lab.root, 'said'); await T.hear({ id: 'sess_next_door', cwd, createdAt: 'x' }, cwd);
  fs.writeFileSync(fake, `const fs = require('fs'), mode = fs.readFileSync(${JSON.stringify(mode)}, 'utf8'); if (mode === 'ends') process.exit(3);
const emit = row => process.stdout.write(JSON.stringify({ session_id: 'native', ...row }) + '\\n');
require('readline').createInterface({ input: process.stdin }).once('line', line => { fs.appendFileSync(${JSON.stringify(said)}, line + '\\n'); emit({ type: 'system', subtype: 'init', tools: [], model: 'claude-test' });
  emit({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: 'done' }] } }); emit({ type: 'result', subtype: 'success', is_error: false, result: 'done', duration_ms: 5, num_turns: 1 }); process.stdout.write('', () => process.exit(0)); });
`);
  process.env.WCW_FAKE_CLAUDE = fake; configure({ providers: [], activeProvider: '', claudePath: fake });
  try {
    const session = await I.createSession({ cwd }), turn = async (how, message) => { fs.writeFileSync(mode, how); await I.runSessionTurn({ sessionId: session.id, message, cwd, onEvent() {} }); };
    await turn('works', 'one'); T.noteFiles('sess_next_door', [{ file: path.join(cwd, 'told.js'), op: 'modify' }]); await turn('ends', 'two'); await turn('works', 'three'); await turn('works', 'four');
    assert.deepEqual(fs.readFileSync(said, 'utf8').trim().split('\n').map(line => /told\.js/.test(line)), [false, true, false]);
  } finally { delete process.env.WCW_FAKE_CLAUDE; }
});

test('Claude Code: a word that the person puts in while the turn starts comes after the message, not before it', async () => {
  const cwd = folder('order'), fake = path.join(lab.root, 'claude-order.cjs'), said = path.join(lab.root, 'said-order');
  fs.writeFileSync(fake, `const fs = require('fs'), emit = row => process.stdout.write(JSON.stringify({ session_id: 'native', ...row }) + '\\n'); let lines = 0; setTimeout(() => process.exit(4), 20000);
require('readline').createInterface({ input: process.stdin }).on('line', line => { fs.appendFileSync(${JSON.stringify(said)}, line + '\\n'); if (++lines === 1) return emit({ type: 'system', subtype: 'init', tools: [], model: 'claude-test' });
  emit({ type: 'result', subtype: 'success', is_error: false, result: 'done', duration_ms: 5, num_turns: 1 }); process.stdout.write('', () => process.exit(0)); });
`);
  process.env.WCW_FAKE_CLAUDE = fake; configure({ providers: [], activeProvider: '', claudePath: fake, engineMode: 'interactive' });
  try {
    const session = await I.createSession({ cwd }); let put;
    await I.runSessionTurn({ sessionId: session.id, message: 'THE MESSAGE', cwd, onEvent(event) { if (event.type === 'process' && event.state === 'running') setImmediate(() => { put = I.steerSessionCore({ sessionId: session.id, text: 'PUT IN' }); }); } });
    assert.notEqual((await put)?.kind, 'failure', JSON.stringify(await put)); assert.deepEqual(fs.readFileSync(said, 'utf8').trim().split('\n').map(line => /THE MESSAGE/.test(line) ? 'message' : /PUT IN/.test(line) ? 'word' : line), ['message', 'word']);
  } finally { delete process.env.WCW_FAKE_CLAUDE; }
});
