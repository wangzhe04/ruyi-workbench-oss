'use strict';
// Words that were refused stay in the thread (3.2.1; 13br keepWords). Nothing that was refused may refuse a later turn: after each
// kind of refusal a plain sentence reaches the model, and the model hears what became of the one before.
require('../lib/self-isolate-home');
const { test, before, after } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const { startEngines } = require('../lib/turn-end-fixture');
const { textFrames } = require('../lib/fake-openai-provider');
const SUMMARY = '【目标】写报告\n\n【已确认的决定】无\n\n【未完成事项】无\n\n【当前执行状态】\n已完成：写了报告\n进行中：无\n阻塞：无\n下一步：等用户\n\n【关键文件与上下文】\n无';
const steps = { place: null, memories: null };
let engines, app;
before(async () => {
  engines = await startEngines(['StewardHooks', 'runProviderCompact', 'handleApi', 'compactHistoryFromSession', 'CONFIG_SCHEMA', 'VisualPipeline', 'buildClaudeRecoveryHistory']); app = engines.app;
  global.__refusedStep = async step => { const act = steps[step]; steps[step] = null; return act && act(); };
  app.__eval(`{ const real = StewardHooks.acquireTurnSlot; StewardHooks.acquireTurnSlot = async (...a) => await __refusedStep('place') || real(...a); }`);
  app.__eval(`{ const real = resolveMemoryPreflight; resolveMemoryPreflight = async (...a) => { await __refusedStep('memories'); return real(...a); }; }`);
});
after(async () => { delete global.__refusedStep; await engines.close(); });
const script = { file: false }, route = { engine: 'openai', providerId: 'fake' };
const stop = id => app.requestSessionExecutionStop(id, app.sessionExecutionSnapshot(id), 'stopped');
const rows = session => session.messages.filter(m => m.role !== 'system').map(m => [m.role, m.content.slice(0, 40), Array.from(m.attachments || [], a => a?.name).join(), m.source === 'aborted' ? 'stopped' : '']);
// What the engine was given in the last turn, as one text.
const given = engine => engine === 'claude' ? fs.readFileSync(path.join(engines.root, 'gate', 'claude-prompt'), 'utf8')
  : JSON.stringify(engines.state.requests.at(-1)?.messages.filter(m => m.role !== 'system') || null);
const reference = 'https://ruyi.invalid/protected-image/' + 'e'.repeat(32);
const picture = { id: 'file_' + 'a'.repeat(16), name: 'holiday-of-li.png', kind: 'image', sealed: true, protectedImage: { reference } };
const failed = turn => turn.events.filter(e => e.type === 'error').map(e => e.error).join();
const PROTECTED = () => ({ configSchema: app.CONFIG_SCHEMA, privacyModeV1: 'enhanced', privacyTechnicalV1: false, privacyRulesV1: [], credentialEncryptionV1: true, providers: engines.config.providers.map(p => ({ ...p, apiKey: '', vision: true })) });
async function hello(engine, session, input) {
  const turn = await engines.run(engine, { session, message: 'hello', script, input });
  assert.equal(failed(turn), '', engine); assert.equal(turn.result.ok, true, engine); assert.deepEqual([rows(turn.session).at(-1)[0], rows(turn.session).at(-1)[3]], ['assistant', ''], engine + ': answered, and nothing says that it was stopped');
  assert.match(given(engine), /hello/, engine + ' got the sentence'); return turn;
}

test('a protected picture that is refused: the words stay, and the thread goes on', async () => {
  engines.state.config = PROTECTED();
  try {
    const first = await engines.run('provider', { message: 'Look at this.', script, input: { source: 'http', attachments: [picture] } });
    assert.match(failed(first), /privacy\.image_expired/); assert.equal(engines.state.requests.length, 0, 'the control: it is refused before the model');
    assert.deepEqual(rows(first.session).map(r => r.slice(0, 3)), [['user', 'Look at this.', 'holiday-of-li.png'], ['assistant', '这一回合没有开始。', '']]);
    // The page has the sentence for the reason, so the reason is kept as its code, where the page looks for it after a reload.
    assert.deepEqual(JSON.parse(JSON.stringify(first.session.messages.at(-1).segments)), [{ id: 'segment-1', type: 'text', text: '这一回合没有开始。' }, { id: 'segment-2', type: 'error', text: 'privacy.image_expired', errorClass: '', code: 'privacy.image_expired' }]);
    const next = await hello('provider', first.session), text = given('provider');
    assert.match(text, /Look at this\./); assert.match(text, /protected\.png: image of an earlier message, not attached here/);
    assert.ok(!text.includes(reference) && !text.includes('holiday-of-li'), 'neither the reference nor the name goes out');
    await hello('provider', next.session);
    // Sent once more with the refused picture: refused again, and the thread still goes on.
    const again = await engines.run('provider', { session: next.session, message: 'And now?', script, input: { source: 'http', attachments: [picture] } });
    assert.match(failed(again), /privacy\.image_expired/); await hello('provider', again.session);
  } finally { engines.state.config = {}; }
});

// Threads that hold such a row already: written by a test version of 3.2.1, or by Kimi Code (up to 3.3), which had not read the sentence yet.
test('a stored picture whose reference is not valid any more: the provider and Claude Code go on', async () => {
  const seq = { turnSeq: 1, createdAt: '2026-12-24T08:00:00.000Z' };
  const stored = [{ role: 'user', content: 'Look at this.', attachments: [picture], ...seq }, { role: 'assistant', content: 'This turn did not begin.', source: 'fallback', ...seq },
    { role: 'user', content: 'And the second one.', attachments: [{ ...picture, name: 'second.png' }], steered: true, unheard: true, ...seq }];
  const thread = engine => engines.thread(engine, session => { session.messages = structuredClone(stored); session.turnSeq = 1; });
  engines.state.config = PROTECTED();
  try { await hello('provider', await thread('provider')); const text = given('provider'); assert.equal(text.split('image of an earlier message').length, 3, text); assert.ok(!text.includes(reference) && !text.includes('second.png')); }
  finally { engines.state.config = {}; }
  // It does not run while protection is on, so this is a thread from before it was switched off. The files stay sealed.
  for (const engine of ['claude']) {
    await hello(engine, await thread(engine)); const text = given(engine);
    assert.ok(text.includes('Look at this.') && text.includes('没有读到] And the second one.') && text.split('image of an earlier message').length > 2 && !text.includes('second.png') && !text.includes('holiday-of-li') && !text.includes(reference), engine + ' ' + text.slice(0, 900));
  }
});

// The picture was accepted and answered. A minute later its reference is void, and it is still part of every request.
test('an old picture that may not go out any more becomes a line of text, and the message is sent', async () => {
  const image = url => [{ type: 'text', text: 'Look at this.' }, { type: 'image_url', image_url: { url } }], seq = { turnSeq: 1, createdAt: '2026-12-24T08:00:00.000Z' };
  engines.state.config = PROTECTED();
  try {
    for (const url of [reference, 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==']) {
      const session = await engines.thread('provider', fresh => { Object.assign(fresh, { turnSeq: 1, providerHistoryCursor: 2, providerHistory: [{ role: 'user', content: image(url) }, { role: 'assistant', content: 'A beach.' }],
        messages: [{ role: 'user', content: 'Look at this.', attachments: [picture], ...seq }, { role: 'assistant', content: 'A beach.', engine: 'openai', source: 'provider:fake', ...seq }] }); });
      const next = await hello('provider', session), text = given('provider');
      assert.ok(text.includes('Look at this.') && text.includes('历史媒体已省略') && !text.includes(url), text.slice(0, 600));
      assert.ok(!JSON.stringify(next.session.providerHistory).includes(url), 'it is written down, so it happens once');
      assert.equal(next.events.filter(e => e.type === 'stderr' && e.text.includes('之前的图片')).length, 1, 'the person is told, once');
      // The picture of the message itself is refused as ever, and nothing of it goes out.
      const again = await engines.run('provider', { session: next.session, message: 'And this one?', script, input: { source: 'http', attachments: [picture] } });
      assert.match(failed(again), /privacy\.image_expired/); assert.equal(engines.state.requests.length, 0);
    }
  } finally { engines.state.config = {}; }
});

test('the same for a picture whose own turn failed, and for a reference that is left over when protection is off', async () => {
  const image = { role: 'user', content: [{ type: 'text', text: 'Look at this.' }, { type: 'image_url', image_url: { url: reference } }] }, seq = { turnSeq: 1, createdAt: '2026-12-24T08:00:00.000Z' };
  const before = [{ role: 'user', content: 'Good morning.' }, { role: 'assistant', content: 'Good morning!' }];
  for (const [name, config, history] of [['failed', PROTECTED(), [image]], ['failed later', PROTECTED(), [...before, image]], ['protection off', {}, [image, ...before.slice(1)]], ['protection off, failed', {}, [...before, image]]]) {
    engines.state.config = config;
    try {
      const session = await engines.thread('provider', fresh => { Object.assign(fresh, { turnSeq: 1, providerHistoryCursor: 2, providerHistory: structuredClone(history), messages: [{ role: 'user', content: 'Look at this.', attachments: [picture], ...seq }, { role: 'assistant', content: '[Fake] HTTP 429', source: 'fallback', ...seq }] }); });
      const next = await hello('provider', session), text = given('provider');
      assert.ok(text.includes('Look at this.') && !text.includes('ruyi.invalid'), name + ' ' + text.slice(0, 500)); await hello('provider', next.session);
    } finally { engines.state.config = {}; }
  }
});

test('only the pictures that are refused go, the oldest first; other refusals and the picture of this message stay as they are', async () => {
  const row = name => ({ role: 'user', content: [{ type: 'text', text: name }, { type: 'image_url', image_url: { url: 'data:' + name } }] }), answer = { role: 'assistant', content: 'seen' };
  const refuse = code => Object.assign(new Error(code), { code }), has = (history, name) => JSON.stringify(history).includes('data:' + name);
  const history = [row('old'), answer, row('new'), answer, row('now')]; let tries = 0;
  const sent = await app.VisualPipeline.sendWithoutOldPictures(() => history, async () => { tries++; if (has(history, 'old')) throw refuse('privacy.image_expired'); return 'sent'; });
  assert.deepEqual([sent, tries, has(history, 'old'), has(history, 'new'), has(history, 'now')], ['sent', 2, false, true, true]);
  await assert.rejects(app.VisualPipeline.sendWithoutOldPictures(() => history, async () => { throw refuse('privacy.image_expired'); }), { code: 'privacy.image_expired' });
  assert.deepEqual([has(history, 'new'), has(history, 'now')], [false, true], 'the picture of this message is not taken out in silence');
  for (const code of ['privacy.image_cleanup_failed', 'privacy.policy_changed', 'ECONNRESET', undefined]) {
    const kept = [row('old'), answer, row('now')]; let once = 0;
    await assert.rejects(app.VisualPipeline.sendWithoutOldPictures(() => kept, async () => { once++; throw refuse(code); })); assert.deepEqual([once, has(kept, 'old')], [1, true], String(code));
  }
});

test('a stopped order is not open for the compaction model; many files do not push the talk out of the recovery copy; a broken file entry blocks nothing', async () => {
  assert.deepEqual(app.compactHistoryFromSession({ messages: [{ role: 'user', content: 'Delete the old folder.' }, { role: 'assistant', content: '', source: 'aborted' }] }).map(m => m.content), ['Delete the old folder.', '[stopped before answering]']);
  const files = Array.from({ length: 12 }, (_, i) => ({ name: 'a-file-with-a-long-name-' + i + '.txt', path: 'C:/work/some/folder/a-file-with-a-long-name-' + i + '.txt' }));
  const many = Array.from({ length: 60 }, (_, i) => [{ role: 'user', content: 'question ' + i + '.', attachments: files }, { role: 'assistant', content: 'answer ' + i + '.' }]).flat();
  const copy = app.buildClaudeRecoveryHistory(many, list => list.map(f => f.name + ': ' + f.path).join('\n'));
  assert.ok(copy.includes('question 0.') && copy.includes('question 59.\na-file-with'), String(copy.length));
  for (const engine of ['provider', 'claude']) {
    await hello(engine, await engines.thread(engine, fresh => { fresh.turnSeq = 1; fresh.messages = [{ role: 'user', content: 'With odd files.', attachments: [null, {}, 'x'], turnSeq: 1 }, { role: 'assistant', content: 'ok', turnSeq: 1 }, { role: 'user', content: 'No list.', attachments: { length: 1 }, turnSeq: 1 }]; }));
    assert.match(given(engine), /With odd files\./);
  }
});

test('refused because protection does not allow the engine: after it is switched off the thread goes on', async () => {
  for (const engine of ['claude']) {
    engines.state.config = PROTECTED(); let turn;
    try { turn = await engines.run(engine, { message: 'Read this for me.', script, input: { source: 'http' } }); } finally { engines.state.config = {}; }
    assert.equal(failed(turn), 'privacy.engine_not_supported'); assert.equal(turn.session.messages[0].content, 'Read this for me.');
    await hello(engine, turn.session); assert.match(given(engine), /Read this for me\./);
  }
});

// Not all of these are refusals today: a file that is gone or too big is named to the model with a note. The promise is the same.
// All in one thread, one after the other: each of them would block the next one.
test('a file that is gone, one that is too big, an unknown skill, a missing folder, a model that says no, an address that is gone', async () => {
  const vision = { providers: engines.config.providers.map(p => ({ ...p, vision: true })) }, big = path.join(engines.work, 'big.png'); fs.writeFileSync(big, Buffer.alloc(6 * 1024 * 1024, 1));
  const kinds = {
    'file gone': { input: { attachments: [{ id: 'f1', name: 'gone.txt', path: path.join(engines.work, 'gone.txt'), size: 3 }] }, hears: /gone\.txt/ },
    'picture gone': { input: { attachments: [{ id: 'f2', name: 'gone.png', path: path.join(engines.work, 'gone.png'), size: 3, kind: 'image' }] }, hears: /图片读取失败/ },
    'picture too big': { input: { attachments: [{ id: 'f3', name: 'big.png', path: big, size: 6 * 1024 * 1024, kind: 'image' }] }, hears: /图片过大未发送/ },
    'unknown skill': { message: '/no-such-skill please' },
    'folder gone': { input: { cwd: path.join(engines.root, 'nowhere') } },
    'model says no': { end: 'fail' },
    'address gone': { patch: session => { session.engineRoute = { engine: 'openai', providerId: 'gone', model: 'm' }; session.engineRouteScope = 'thread'; }, refused: /gone/ },
  };
  engines.state.config = vision;
  try {
    let session = await engines.thread('provider'); const heard = [];
    for (const [kind, { message = 'Please do this: ' + kind, input = {}, end, patch, hears, refused }] of Object.entries(kinds)) {
      if (patch) { await app.mutateSession(session.id, patch); session = await app.loadSession(session.id); }
      const turn = await engines.run('provider', { session, message, end, script, input: { source: 'http', ...input } });
      if (refused) assert.match(failed(turn), refused, kind); else { assert.equal(failed(turn), '', kind); if (hears) assert.match(given('provider'), hears, kind); }
      assert.equal(turn.session.messages.filter(m => m.role === 'user' && m.content === message).length, 1, kind + ': the words stand there once');
      if (patch) await app.mutateSession(session.id, fresh => { fresh.engineRoute = route; });
      heard.push(message); session = await app.loadSession(session.id);
    }
    await hello('provider', session); for (const message of heard) assert.ok(given('provider').includes(message), message);
    for (const engine of ['claude']) {
      const first = await engines.run(engine, { message: 'Please do this.', end: 'fail', script, input: { source: 'http', ...kinds['file gone'].input } });
      await hello(engine, first.session); assert.ok(given(engine).includes('Please do this.') && given(engine).includes('gone.txt'), engine);
    }
  } finally { engines.state.config = {}; }
});

// The person pressed Stop while the turn waited for its place.
async function kept(engine, session, message, attachments) {
  steps.place = () => ({ granted: false });
  const turn = await engines.run(engine, { session, message, script, input: { source: 'http', attachments } });
  assert.deepEqual(rows(turn.session).slice(-2).map(r => r.slice(2)), [[attachments.map(a => a.name).join(), ''], ['', 'stopped']], engine); return turn;
}
test('Claude Code hears of a sentence that was kept: with its file, also a long one, also right after a compaction', async () => {
  const file = { id: 'n1', name: 'numbers.csv', path: path.join(engines.work, 'numbers.csv'), size: 3, textPreview: 'a,b' }; fs.writeFileSync(file.path, 'a,b');
  for (const engine of ['claude']) for (const compacted of [false, true]) {
    const who = engine + (compacted ? ', compacted' : ''), first = await engines.run(engine, { message: 'Words from the beginning.', script });
    if (compacted) await app.mutateSession(first.id, session => { session.agentRecoverySummary = 'WHAT HAPPENED BEFORE'; session.messages.push({ role: 'system', source: 'compact', compactKind: 'external', content: 'compacted', createdAt: 'x' }); });
    const turn = await kept(engine, await app.loadSession(first.id), 'Sum this. ' + 'x'.repeat(7000), [file]);
    const next = await hello(engine, turn.session), text = given(engine);
    assert.ok(text.includes('Sum this. xxx') && text.includes('numbers.csv: ') && text.includes('[stopped before answering]'), who);
    assert.ok(!text.includes('没有读到'), who + ': it was stopped on purpose, so it is no new order');
    assert.equal(text.includes('WHAT HAPPENED BEFORE'), compacted, who); assert.equal(text.includes('Words from the beginning.'), !compacted, who + ': the summary stands for what came before it');
    assert.equal(next.session.agentRecoverySummary, undefined, who);
  }
});

// A summary leaves out what was put in and not read (10). The next turn says it, and is stopped: the summary still stands for the time before, and nothing but these words tells of them
// once the program's own conversation cannot be taken up again (another endpoint, another folder).
test('words from before a summary that were read after it are not lost when the next conversation begins from that summary', async () => {
  const first = await engines.run('claude', { message: 'Words from the beginning.', script });
  await app.mutateSession(first.id, session => {
    session.messages.push({ role: 'user', content: 'Use the figures of May.', steered: true, unheard: true, turnSeq: session.turnSeq, createdAt: 'w' });
    session.agentRecoverySummary = 'WHAT HAPPENED BEFORE'; session.claudeSessionId = null;
    session.messages.push({ role: 'system', source: 'compact', compactKind: 'external', content: 'compacted', createdAt: 'x' });
  });
  const turn = await engines.run('claude', { session: await app.loadSession(first.id), message: 'Go on.', end: 'stop', script: { ...script, says: 'I have begun.' } });
  assert.match(given('claude'), /Use the figures of May\./); assert.equal(turn.session.agentRecoverySummary, 'WHAT HAPPENED BEFORE');
  assert.equal(turn.session.messages.find(row => row.steered).unheard, undefined, 'it was read');
  await app.mutateSession(first.id, session => { session.claudeSessionId = null; });
  await hello('claude', await app.loadSession(first.id)); const text = given('claude');
  assert.match(text, /WHAT HAPPENED BEFORE/); assert.equal(text.split('Use the figures of May.').length, 2, text);
  assert.ok(text.indexOf('Use the figures of May.') < text.indexOf('Go on.')); assert.ok(!text.includes('Words from the beginning.'));
});

test('"compact now" does not take words for told that the provider never got', async () => {
  const cases = {
    'a kept sentence': async session => (await kept('provider', session, 'KEPT words', [])).session,
    // Marked so by an earlier version (a stopped turn of Kimi Code).
    'a sentence that is still marked as unread': async session => (await app.mutateSession(session.id, fresh => { fresh.messages.push({ role: 'user', content: 'KEPT words', steered: true, unheard: true, turnSeq: fresh.turnSeq, createdAt: new Date().toISOString() }); }), app.loadSession(session.id)),
    'a whole turn of Claude Code': async session => (await engines.run('claude', { session, message: 'KEPT words', script, input: { engineRoute: { engine: 'agent', agentCliType: 'claude' } } })).session,
  };
  for (const [name, add] of Object.entries(cases)) {
    const first = await engines.run('provider', { message: 'First. ' + 'words '.repeat(400), script, answer: 'The very first answer.' }), session = await add(first.session);
    await app.mutateSession(session.id, fresh => { fresh.engineRoute = route; }); engines.use('provider');
    engines.state.judge = () => textFrames(SUMMARY); let done;
    try { done = await app.runProviderCompact(session.id, {}); } finally { engines.state.judge = null; }
    assert.deepEqual([done.ok, done.level], [true, 2], name + JSON.stringify(done));
    const next = await hello('provider', await app.loadSession(session.id), { engineRoute: route }), text = given('provider');
    assert.equal(text.split('KEPT words').length - 1, 1, name); assert.ok(text.includes('下一步：等用户') && !text.includes('The very first answer.'), name + ': the control, the rest is summed up');
    await hello('provider', next.session, { engineRoute: route }); assert.equal(given('provider').split('KEPT words').length - 1, 1, name + ': told once');
  }
});

test('stopped after the sentence was stored and before the model was asked: it is marked as stopped, for the person and for the model', async () => {
  for (const engine of ['provider', 'claude']) {
    const session = await engines.thread(engine); steps.memories = () => { stop(session.id); };
    const turn = await engines.run(engine, { session, message: 'Delete the old folder.', script, input: { source: 'http' } });
    assert.equal(steps.memories, null, engine + ': the control, it got that far'); assert.equal(turn.result.stopped, true);
    assert.deepEqual(rows(turn.session), [['user', 'Delete the old folder.', '', ''], ['assistant', '', '', 'stopped']], engine);
    await hello(engine, turn.session); assert.ok(given(engine).includes('[stopped before answering]'), engine);
  }
});
