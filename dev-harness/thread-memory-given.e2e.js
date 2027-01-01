'use strict';
require('./lib/self-isolate-home.js');
// E2E (4.0): a memory that is given to one thread is in what the model is really asked - and gone after the person takes it back.
// Real workbench, scripted service, stand-in for Claude Code; no network.
//   [P] a service (fake-openai-provider): not there before; there after "give", with who gave it; another thread of the same folder does not have it;
//       after "take" it is in no message of the next request, not in the older ones either; "give" brings it back.
//   [C] Claude Code: the same in the envelope of the turn. Its own transcript keeps the older turn, so the next one says that this memory does not count any more.
//   [R] the two routes: token, unknown ids, another project's note, the count.
//   [W] whole lists, as the memory window of 3.5 sent them: only from who has seen the thread as it is now. What was taken away one by one stays away when another
//       one is switched on, and over off and on again.
const cp = require('child_process'), fs = require('fs'), http = require('http'), os = require('os'), path = require('path');
const { killOwnTree } = require('./lib/kill-own-tree'), { getFreePort } = require('./free-port.js'), { createRunner } = require('./lib/harness'), { startFakeProvider, textFrames } = require('./lib/fake-openai-provider');
const WB = path.resolve(__dirname, '..', 'ruyi-workbench'), FAKE_CLAUDE = path.join(WB, 'tools', 'fake-claude.js');
const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-thread-memory-')), t = createRunner('THREAD MEMORY GIVEN'), { ok } = t, sleep = ms => new Promise(done => setTimeout(done, ms));

function call(port, method, route, body, headers = {}, lines = false) {
  return new Promise((resolve, reject) => {
    const raw = body ? JSON.stringify(body) : '', req = http.request({ host: '127.0.0.1', port, path: route, method, headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(raw), ...headers } }, res => {
      let out = ''; res.setEncoding('utf8'); res.on('data', part => { out += part; });
      res.on('end', () => { if (lines) return resolve(out.split('\n').filter(line => line.trim()).map(line => { try { return JSON.parse(line); } catch { return {}; } })); try { resolve({ status: res.statusCode, ...JSON.parse(out) }); } catch { resolve({ status: res.statusCode, raw: out }); } });
    });
    req.on('error', reject); req.setTimeout(60000, () => req.destroy(new Error('no answer: ' + route))); if (raw) req.write(raw); req.end();
  });
}
async function waitFor(look, tries = 150, gap = 100) { for (let i = 0; i < tries; i++) { const got = await look(); if (got) return got; await sleep(gap); } return null; }
async function start(name, config, env = {}) {
  const home = path.join(ROOT, name), port = await getFreePort(); fs.mkdirSync(home, { recursive: true }); fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify(config));
  const child = cp.spawn(process.execPath, ['app/server.js', 'serve', '--port', String(port)], { cwd: WB, windowsHide: true, env: { ...process.env, RUYI_HOME: home, WIN_CLAUDE_WORKBENCH_HOME: home, ...env } });
  let log = ''; child.stdout.on('data', d => { log += d; }); child.stderr.on('data', d => { log += d; });
  const stop = () => { try { killOwnTree(child); } catch { /* gone */ } };
  if (!await waitFor(() => call(port, 'GET', '/health').catch(() => null))) { stop(); throw new Error('workbench did not start: ' + log.slice(-800)); }
  const token = ((await call(port, 'GET', '/')).raw.match(/name="wcw-token"\s+content="([a-f0-9]+)"/) || [])[1], headers = { 'x-wcw-token': token };
  await call(port, 'GET', '/api/capabilities', null, headers).catch(() => null);
  return { stop, home, open: (method, route, body) => call(port, method, route, body), api: (method, route, body) => call(port, method, route, body, headers),
    say: (message, cwd, sessionId) => call(port, 'POST', '/api/chat/stream', { message, cwd, ...(sessionId ? { sessionId } : {}) }, {}, true) };
}
const textOf = message => (typeof message.content === 'string' ? message.content : (Array.isArray(message.content) ? message.content : []).map(part => String((part && part.text) || '')).join('\n'));
const idOf = events => ((events.find(event => event.type === 'session') || {}).session || {}).id;
const codeOf = answer => (answer.error && answer.error.code) || '';
const MARK = 'quarterly-figures-in-thousands', NOTE = { id: 'house-style', scope: 'project', type: 'lesson', name: 'House style', description: MARK, body: 'x' };
const give = (wb, sessionId, action, more = {}) => wb.api('POST', '/api/session/memory-pins', { sessionId, action, id: NOTE.id, scope: 'project', ...more });

(async () => {
  let fake = null; const running = [];
  try {
    const WORK = path.join(ROOT, 'work'), OTHER = path.join(ROOT, 'other'); fs.mkdirSync(WORK); fs.mkdirSync(OTHER);
    const base = { configSchema: 12, permissionMode: 'bypass', defaultWorkspace: WORK, stewardThreadBriefV1: false, autoImportClaudeCodeMcp: false, desktopMcp: { enabled: false, command: '', args: [], cwd: '', autodetect: false } };
    // ════════ [P] ════════
    fake = await startFakeProvider({ handler: () => textFrames('ok') });
    const P = await start('home-p', { ...base, providers: [{ id: 'fake', label: 'Fake', type: 'openai-compat', baseUrl: fake.url, apiKey: 'k', model: 'fake-model' }], activeProvider: 'fake' }); running.push(P);
    const there = idOf(await P.say('a thread over there', OTHER));   // notes are kept for a folder in which a thread works
    ok((await P.api('POST', '/api/memory', { memory: NOTE, cwd: WORK })).ok && (await P.api('POST', '/api/memory', { memory: { ...NOTE, id: 'elsewhere', description: 'of-another-project' }, cwd: OTHER, sessionId: there })).ok, 'P0 two notes in two projects');
    const asked = words => fake.requests.filter(body => body && Array.isArray(body.messages)).find(body => { const last = body.messages.filter(message => message.role === 'user').at(-1); return last && textOf(last).includes(words); });
    const sent = body => { if (!body) throw new Error('the thread has sent no such request'); return body.messages; }, all = body => sent(body).map(textOf).join('\n'), last = body => textOf(sent(body).filter(message => message.role === 'user').at(-1));
    const sid = idOf(await P.say('first zebra', WORK)); ok(!!sid && !all(asked('first zebra')).includes(MARK), 'P1 no word of the message points to the note: it is not sent');
    const given = await give(P, sid, 'give'); ok(given.ok && given.count === 1 && given.rows[0].by === 'person' && given.rows[0].state === 'given' && given.rows[0].text === MARK, 'P2 given to the thread: ' + JSON.stringify(given).slice(0, 300));
    await P.say('second zebra', WORK, sid); const second = last(asked('second zebra'));
    ok(/<workbench-memory-given>[\s\S]*House style \[house-style\]\(project\):quarterly-figures-in-thousands — 用户加的[\s\S]*<\/workbench-memory-given>/.test(second), 'P3 the next request has it, and who gave it: ' + second.slice(0, 500));
    await P.say('third zebra', WORK, sid); ok(all(asked('third zebra')).includes(MARK), 'P4 and the one after that');
    await P.say('neighbour zebra', WORK); ok(!all(asked('neighbour zebra')).includes(MARK), 'P5 another thread of the same folder does not have it');
    const taken = await give(P, sid, 'take'); ok(taken.ok && taken.count === 0 && taken.rows.length === 0 && taken.excluded.some(row => row.id === NOTE.id && row.title === 'House style'), 'P6 taken away, and named as such');
    await P.say('fourth zebra', WORK, sid); ok(asked('fourth zebra') && !all(asked('fourth zebra')).includes(MARK), 'P7 no message of the next request has it, not the older ones either');
    await P.say('fifth quarterly-figures-in-thousands House style?', WORK, sid); ok(!all(asked('fifth quarterly')).includes('[house-style]'), 'P8 asking for it by its words does not bring it back');
    ok((await give(P, sid, 'give')).count === 1, 'P9 given again'); await P.say('sixth zebra', WORK, sid); ok(last(asked('sixth zebra')).includes('[house-style]'), 'P10 and it is there again');
    // ════════ [R] ════════
    ok((await P.open('GET', '/api/session/memory-view?sessionId=' + sid)).status === 403 && (await P.open('POST', '/api/session/memory-pins', { sessionId: sid, action: 'give', id: NOTE.id })).status === 403, 'R1 without the token of the page: refused');
    const far = await give(P, sid, 'give', { id: 'elsewhere' }); ok(far.status === 404 && codeOf(far) === 'memory.not_for_thread', 'R2 the note of another project cannot be given: ' + JSON.stringify(far).slice(0, 200));
    ok((await give(P, sid, 'keep')).status === 400 && (await give(P, 'nobody', 'give')).status === 404, 'R3 an unknown action, an unknown thread');
    ok((await P.api('POST', '/api/session/memories', { sessionId: sid, memories: [], memoriesExplicit: true })).ok && codeOf(await give(P, sid, 'give')) === 'memory.thread_off', 'R4 memory is switched off for this thread: that stays');
    const off = await P.api('GET', '/api/session/memory-view?sessionId=' + sid); ok(off.mode === 'off' && off.count === 0 && off.rows[0].state === 'resting', 'R5 the page sees that what was given rests: ' + JSON.stringify(off).slice(0, 300));
    await P.say('seventh zebra', WORK, sid); ok(asked('seventh zebra') && !all(asked('seventh zebra')).includes('[house-style]'), 'R6 and nothing of it is sent, in the older messages neither');
    // ════════ [W] ════════
    for (const id of ['second-note', 'third-note']) await P.api('POST', '/api/memory', { memory: { ...NOTE, id, name: id, description: 'about ' + id }, cwd: WORK });
    const wid = idOf(await P.say('first yak', WORK)), list = (...ids) => ids.map(id => ({ id, scope: 'project' })), window_ = body => P.api('POST', '/api/session/memories', { sessionId: wid, ...body }), away = answer => (answer.memoryExclusions || []).map(row => row.id).join();
    const rev = async () => (await P.api('GET', '/api/session/memory-view?sessionId=' + wid)).fields.memoryRevision, seen = await rev(); ok(codeOf(await window_({ memories: list(NOTE.id) })) === 'memory.thread_changed', 'W0 a list without the thread it was made from: refused');
    await window_({ memories: list(NOTE.id, 'second-note'), rev: seen }); const cut = await give(P, wid, 'take'); ok(cut.mode === 'fixed' && cut.rows.map(row => row.id).join() === 'second-note' && cut.excluded[0].id === NOTE.id, 'W1 taken out of a list chosen by hand');
    const more = await window_({ memories: list(NOTE.id, 'second-note', 'third-note'), rev: seen }); ok(more.status === 409 && codeOf(more) === 'memory.thread_changed', 'W2 another one is switched on by a page that still counts the first: refused: ' + JSON.stringify(more).slice(0, 300));
    const third = await give(P, wid, 'allow', { id: 'third-note' }); ok(third.rows.map(row => row.id).sort().join() === 'second-note,third-note' && away(third.fields) === NOTE.id, 'W3 as one change it is added: ' + JSON.stringify(third.fields)); await P.say('second yak', WORK, wid);
    ok(last(asked('second yak')).includes('[third-note]') && !all(asked('second yak')).includes('[house-style]'), 'W4 and is not in the request');
    const shut = await window_({ memories: [] }); ok(shut.ok && away(shut) === NOTE.id, 'W5 memory off for this thread: it is remembered'); const back = await window_({ useDefault: true, memoryExclusions: [] }); ok(back.ok && back.memoriesExplicit === false && away(back) === NOTE.id, 'W6 "restore" brings back the automatic choice, not this one: ' + JSON.stringify(back).slice(0, 300));
    await P.say('third yak quarterly-figures-in-thousands House style?', WORK, wid); ok(asked('third yak') && !all(asked('third yak')).includes('[house-style]'), 'W7 and asking by its words does not find it');
    const shown = await P.api('GET', '/api/session/memory-view?sessionId=' + wid); ok(shown.mode === 'auto' && shown.excluded.map(row => row.id).join() === NOTE.id, 'W8 the list names it, with its own "give it back"'); ok((await give(P, wid, 'give')).excluded.length === 0, 'W9 which brings it back');
    const many = await window_({ useDefault: true, memoryExclusions: Array.from({ length: 257 }, (_, i) => ({ id: 'smem_' + String(i).padStart(16, '0'), scope: 'steward' })) }); ok(many.status === 409 && codeOf(many) === 'memory.thread_off_full', 'W10 more than can be kept is refused, not cut: ' + JSON.stringify(many).slice(0, 200));
    P.stop();

    // ════════ [C] ════════
    const cap = path.join(ROOT, 'stdin.txt'), C = await start('home-c', { ...base, configSchema: 7, activeProvider: '', engineMode: 'interactive', includePartialMessages: false, autoResumeClaudeSessions: true },
      { WCW_FAKE_CLAUDE: FAKE_CLAUDE, WCW_FAKE_STDIN_CAPTURE: cap, WCW_FAKE_SID: 'fake-claude-thread-memory-0001' }); running.push(C);
    ok((await C.api('POST', '/api/memory', { memory: NOTE, cwd: WORK })).ok, 'C0 the note');
    let csid = ''; const turn = async words => { fs.rmSync(cap, { force: true }); const events = await C.say(words, WORK, csid); csid = csid || idOf(events); await waitFor(() => fs.existsSync(cap), 50); try { return JSON.parse(fs.readFileSync(cap, 'utf8')).message.content[0].text; } catch { return 'no request'; } };
    const one = await turn('first zebra'); ok(one.includes('first zebra') && !one.includes(MARK), 'C1 not there before');
    ok((await give(C, csid, 'give')).count === 1, 'C2 given'); const two = await turn('second zebra');
    ok(/<workbench-memory-given>[\s\S]*\[house-style\]\([^)]*house-style\.md\):quarterly-figures-in-thousands — 用户加的/.test(two) && two.indexOf('</workbench-memory-given>') < two.indexOf('<current_user_message>') && !two.includes('拿掉了'), 'C3 in the envelope of the turn, with the path that Claude Code reads: ' + two.slice(0, 400));
    ok((await give(C, csid, 'take')).count === 0, 'C4 taken away'); const three = await turn('third zebra');
    ok(three.includes('third zebra') && !three.includes(MARK) && /用户把这些记忆从这条线程里拿掉了[^\n]*house-style/.test(three), 'C5 not there any more, and the turn says that it does not count: ' + three.slice(0, 400));
    ok((await give(C, csid, 'give')).count === 1, 'C6 given again'); const four = await turn('fourth zebra'); ok(four.includes(MARK) && !four.includes('拿掉了'), 'C7 there again');
    ok((await C.api('DELETE', '/api/memory/' + NOTE.id, { scope: 'project', cwd: WORK })).ok, 'C8 the note is deleted from the library'); const five = await turn('fifth zebra');
    ok(five.includes('fifth zebra') && !five.includes(MARK) && /专门给过这条线程[^\n]*已经收回/.test(five), 'C9 nobody took it away from the thread, and still the turn says that it does not count any more: ' + five.slice(0, 400));
    ok((await C.api('POST', '/api/memory', { memory: { ...NOTE, id: 'found-by-words', name: 'Giraffe', description: 'giraffe colours' }, cwd: WORK })).ok, 'C10 another note'); const six = await turn('sixth giraffe colours'); ok(six.includes('[found-by-words]'), 'C11 found by the words of the message');
    await give(C, csid, 'take', { id: 'found-by-words' }); const seven = await turn('seventh giraffe colours'); ok(!seven.includes('giraffe colours —') && !seven.includes('[found-by-words](') && /拿掉了[^\n]*found-by-words/.test(seven), 'C12 taken away although it was only found: the turn says so, too: ' + seven.slice(0, 400));
  } catch (error) {
    t.fail('fatal: ' + (error && error.stack || error));
  } finally {
    for (const one of running) one.stop();
    if (fake) await fake.close();
    if (!t.failures) { try { fs.rmSync(ROOT, { recursive: true, force: true }); } catch { /* best-effort */ } } else console.log('[kept for inspection] ' + ROOT);
  }
  t.done({ exit: true });
})();
