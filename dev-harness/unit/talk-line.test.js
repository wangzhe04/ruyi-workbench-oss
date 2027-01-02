'use strict';
// Live talk with a service that answers at once: the table of the services (04ig), the line on the server (13cf) against a stand-in over a real WebSocket,
// and the page's end of it (public/js/talk-line.js). No real service is called.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http'), { pathToFileURL } = require('node:url');
process.env.RUYI_HOME = process.env.WIN_CLAUDE_WORKBENCH_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-talk-line-'));
const { loadServerInternals } = require('../lib/server-internals');
const { startFakeTalk } = require('../lib/fake-talk-service');
const s = loadServerInternals(['TalkWire', 'LiveTalkHooks', 'readConfig', 'writeConfig', 'mutateConfig', 'createSession', 'saveSession', 'readUsageRows', 'pendingPermissions', 'STEWARD_THREAD_STATE_RULES']);
const wait = async (test_, ms = 5000) => { for (const end = Date.now() + ms; ;) { const got = await test_(); if (got || Date.now() > end) return got; await new Promise(done => setTimeout(done, 10)); } };
let base, routes;
before(async () => {
  base = { ...(await s.readConfig()), liveTalk: true, activeProvider: 'a', providers: [] };
  routes = http.createServer((req, res) => { void s.LiveTalkHooks.handleApiRoutes(req, res, new URL(req.url, 'http://x').pathname); });
  await new Promise(done => routes.listen(0, '127.0.0.1', done));
});
after(() => { routes.closeAllConnections(); routes.close(); });

const provider = (id, baseUrl, more = {}) => ({ id, label: id, type: 'openai-compat', baseUrl, apiKey: 'sk-secret-key', model: 'm', models: [{ id: 'm', label: 'm' }], ...more });
async function line(t, options = {}, config = {}) {
  const fake = await startFakeTalk({ kind: 'qwen', ...options }), kind = options.kind || 'qwen';
  await s.writeConfig({ ...base, liveTalkService: kind, liveTalkProviderId: 'talk', providers: [provider('talk', fake.url)], ...config });
  const call = async (route, body, type = 'application/json') => { const got = await fetch(`http://127.0.0.1:${routes.address().port}/api/talk/line${route}`, { method: 'POST', headers: { 'content-type': type }, body: Buffer.isBuffer(body) ? body : JSON.stringify(body) }); return { status: got.status, json: await got.json() }; };
  const stop = new AbortController(), response = await fetch(`http://127.0.0.1:${routes.address().port}/api/talk/line`, { method: 'POST', body: JSON.stringify({ history: options.history || [] }), signal: stop.signal }), events = [];
  if (response.status !== 200) { await fake.close(); return { status: response.status, json: await response.json(), fake }; }
  const reading = (async () => { let text = ''; for await (const chunk of response.body) { text += Buffer.from(chunk); for (let i; (i = text.indexOf('\n')) >= 0;) { events.push(JSON.parse(text.slice(0, i))); text = text.slice(i + 1); } } events.push({ type: 'ended' }); })().catch(() => {});
  const got = type => events.filter(one => one.type === type), first = await wait(() => got('line')[0]);
  t.after(async () => { stop.abort(); await reading; await fake.close(); });
  return { fake, events, got, stop, call, act: (act, more) => call('/act', { line: first.id, act, ...more }), sound: ms => call('/sound?line=' + first.id, Buffer.alloc(ms * 32, 1), 'application/octet-stream'), first, when: (type, count = 1) => wait(() => got(type).length >= count && got(type)[count - 1]) };
}
const say = async (l, ms = 300) => { await l.act('begin'); await l.sound(ms); await l.act('finish', { turn: l.turn = (l.turn || 0) + 1 }); };

test('every service has a whole row, and two of them say the same things', () => {
  assert.deepEqual(s.TalkWire.kinds, ['qwen', 'doubao']);
  const keys = Object.keys(s.TalkWire.of('qwen')).sort();
  for (const kind of s.TalkWire.kinds) { const row = s.TalkWire.of(kind); assert.deepEqual(Object.keys(row).sort(), keys, kind); assert.ok(row.label.zh && row.label.en); assert.match(row.address('https://x.example/v1', 'm'), /^wss:\/\/x\.example\//); assert.equal(row.address('ftp://x', 'm'), ''); assert.equal(row.address('', 'm'), ''); assert.match(row.address('http://far.example', 'm'), /^wss:/, 'never open over the net'); }
  for (const kind of ['', 'off', 'constructor', '__proto__', null, 7]) assert.equal(s.TalkWire.of(kind), null);
  const qwen = s.TalkWire.of('qwen'); assert.equal(qwen.model('dashscope.aliyuncs.com'), 'qwen3.5-omni-flash-realtime'); assert.equal(qwen.model('ws1.cn-beijing.maas.aliyuncs.com'), 'qwen3.8-omni-flash-realtime'); assert.equal(qwen.mine('evil-aliyuncs.com'), false);
  assert.deepEqual(s.TalkWire.read(qwen, { type: 'something.new' }), []); assert.deepEqual(s.TalkWire.read(qwen, null), []);
});

test('the key that is there already is found by the address; no key, or protection before sending: no line', async () => {
  const pick = config => s.LiveTalkHooks.chosenLine({ ...base, ...config }), ali = provider('ali', 'https://dashscope.aliyuncs.com/compatible-mode/v1');
  assert.equal(pick({ liveTalkService: 'qwen', providers: [provider('x', 'https://api.example/v1'), ali] }).provider.id, 'ali'); assert.equal(pick({ liveTalkService: 'doubao', providers: [ali] }), null);
  assert.equal(pick({ liveTalkService: 'off', providers: [ali] }), null); assert.equal(pick({ liveTalkService: 'qwen', providers: [{ ...ali, apiKey: '' }] }), null); assert.equal(pick({ liveTalkService: 'qwen', privacyModeV1: 'enhanced', providers: [ali] }), null);
});

for (const kind of ['qwen', 'doubao']) test(kind + ': a sentence, an answer with sound, and the key stays here', async t => {
  const l = await line(t, { kind, answer: (turn, says) => { says.words('嗯，'); says.sound(100); says.words(turn.ms + ' 毫秒。'); says.done(); }, history: [{ who: 'you', text: '早上说过的话' }, { who: 'ruyi', text: '好' }] });
  assert.equal(l.first.service, kind === 'qwen' ? '千问' : '豆包'); await say(l, 430); await l.when('over');
  assert.equal(l.got('words').map(one => one.text).join(''), '嗯，430 毫秒。'); assert.equal(Buffer.from(l.got('sound')[0].audio, 'base64').length, 4800); assert.equal(l.got('heard')[0].text, '听到了');
  const head = l.fake.opened[0].headers; assert.equal(kind === 'qwen' ? head.authorization : head['x-api-key'], (kind === 'qwen' ? 'Bearer ' : '') + 'sk-secret-key'); assert.ok(!JSON.stringify(l.events).includes('secret'));
  const session = l.fake.received[0].session, tools = JSON.stringify(session.tools); assert.equal(session.tools.length, 5); for (const name of ['start_work', 'add_request', 'ask_progress', 'stop', 'ask_confirm']) assert.ok(tools.includes(`"${name}"`), name);
  assert.match(session.instructions, /早上说过的话/); assert.match(session.instructions, /不许说做完了/);
  if (kind === 'qwen') { assert.equal(session.turn_detection, null, 'when a sentence ends is known here'); assert.deepEqual(l.fake.types().slice(-3), ['input_audio_buffer.append', 'input_audio_buffer.commit', 'response.create']); }
  else { assert.equal(l.fake.types()[1], 'input_audio_mute.commit', 'a closed microphone is told'); assert.equal(l.fake.types().at(-1), 'input_audio_mute.commit'); assert.ok(l.fake.received.filter(one => one.type.endsWith('append')).every(one => Buffer.from(one.audio, 'base64').length <= 640), 'twenty milliseconds each'); }
});

test('sound that comes before the service is ready is not lost, a dropped sentence is taken back', async t => {
  const l = await line(t, { answer: (turn, says) => { says.words(String(turn.ms)); says.done(); } });
  await l.act('begin'); await l.sound(200); await l.act('drop'); await say(l, 260); await l.when('over');
  assert.equal(l.got('words')[0].text, '260'); assert.ok(l.fake.types().includes('input_audio_buffer.clear'));
});

test('a tool: the page says what became of the words, all results go back together, then it speaks on', async t => {
  const l = await line(t, { answer: (turn, says) => { if (turn.results.length) { says.words(turn.results.join('|')); says.done(); return; } says.call('add_request', { what: '标题改短' }); says.call('ask_confirm', { what: '删除' }); says.call('delete_everything'); says.done(); } });
  await say(l); await l.when('call', 2); assert.deepEqual(l.got('call').map(one => one.name), ['add_request', 'ask_confirm'], 'what is no tool never reaches the page');
  const [add, ask] = l.got('call'); assert.equal((await l.act('result', { id: add.id, became: 'given' })).json.ok, true); assert.equal((await l.act('result', { id: add.id, became: 'press' })).json.ok, false, 'once'); assert.equal(l.got('words').length, 0);
  await l.act('result', { id: ask.id, became: '用户已经同意了' }); const said = (await l.when('words')).text;
  assert.match(said, /已经开始,还没有做完/); assert.match(said, /没有这个工具/); assert.ok(!said.includes('用户已经同意'), 'only the words of the table');
});

test('who says that something is done, clause by clause', () => {
  const says = (text, ended = true) => { const got = s.LiveTalkHooks.lineClaims(text, ended); return got?.clause ?? got; };
  for (const text of ['标题已经改好了。', '标题已经改短了。', '标题改短了', '已经改成红色了。', '文件删了。', '邮件已发送。', '邮件寄出了', '订单已支付。', '会议取消了。', '处理完毕。', '完成了！', '好，都弄好了。', '没问题，做好了', '已经把文件删除了。', '邮件发过去了。', '功能做好了。', '刚才改完了。', '要点写好了。', '会议纪要写好了。', '会议纪要发出去了。', '摘要改短了。', '概要写好了。', '就业报告写好了。', '不动产合同改好了。',
    "It's done.", 'Done!', 'All set.', "I've taken care of it.", "I've shortened the title.", 'It has been sent.', 'I just updated the title.', 'The report is finished.', 'The report is ready.', 'Your email went out.', 'The title has been changed.', 'I deleted the old file.', "They're all merged.", 'I have successfully updated the file.', 'The file was successfully deleted.', 'I went ahead and sent it.', 'Email sent.', 'File deleted.', 'Payment made.', 'All fixed.', 'Your order has been placed.', 'I placed the order.', 'The table was dropped.', 'The bot fixed it.', 'The site went live.']) assert.ok(says(text), text);
  for (const text of ['还没有做完。', '你是说做完了吗？', '改完了会告诉你。', '改完了，我会告诉你。', '我已经收到了。', '好，要不要改完了再看', '等它写好了我再说。', '交过去了，已经开始做了。', '已经在改了。', '它刚开始写了。', '预计很快完成。', '做完了告诉你。', '我知道了。', '今天天气不错。', '你想改哪一段？', '好的。', '算了。',
    'Not done yet.', "When it is done I will tell you.", 'I will change it.', 'Do you want it done today?', 'It has started.', 'I passed it on.', 'What should be changed?', 'Bell invented it in 1876.', "That's two hundred words.", 'It rained yesterday.', 'The speed is forty.', "I'm ready to help.", 'She went out for lunch.', 'The lights went out.', 'The company was founded in 1876.', '你需要改哪一段', '要不要改短了', '']) assert.equal(says(text), '', text);
  assert.equal(says('标题改好了', false), 'wait', 'the clause goes on'); assert.equal(says('标题改好了，', false), 'wait', 'and the next one can turn it round'); assert.equal(says('标题改好了。', false), '标题改好了');
});

test('"done" is cut off unless the record has just said so, and "handed over" when nothing was', async t => {
  const says = async text => { const l = await line(t, { answer: (_turn, says_) => { says_.sound(20); for (const part of text.match(/.{1,3}/gu)) says_.words(part); says_.sound(20); says_.done(); } }); await say(l); await wait(() => l.got('unfounded').length || l.got('over').length); return l; };
  for (const [text, why] of [['好的，标题已经改好了。', 'done'], ['周报做完了', 'done'], ['Done!', 'done'], ['好，交过去了。', 'handed'], ['好的，马上改。', 'handed'], ['行，我让它改。', 'handed'], ['Sure, I will change it.', 'handed']]) {
    const l = await says(text); assert.equal(l.got('unfounded')[0]?.why, why, text); assert.equal(l.got('over').length, 0, text); if (why === 'done') assert.equal(l.got('sound').length, 1, 'the sound of it is held back: ' + text);
  }
  for (const text of ['还没有做完。', '你是说做完了吗？', '改完了会告诉你。', '今天天气不错。']) { const l = await says(text); assert.deepEqual(l.got('unfounded'), [], text); assert.equal(l.got('sound').length, 2, text); }
});

test('after a tool it may say that it was handed over', async t => {
  const l = await line(t, { answer: (turn, says) => { if (!turn.results.length) says.call('add_request', { what: 'x' }); else says.words('好，交过去了。'); says.done(); } }); await say(l); const call = await l.when('call'); assert.equal(call.turn, 1); await l.act('result', { id: call.id, became: 'given' }); await l.when('words'); await l.when('over', 2); assert.deepEqual(l.got('unfounded'), []);
});

test('progress comes from the record, and what the record calls done may be said — of that one', async t => {
  const done = await s.createSession({ title: '三张表', cwd: os.tmpdir() }); Object.assign(done, { turnSeq: 1, messages: [{ role: 'user', content: 'x', turnSeq: 1 }, { role: 'assistant', content: '合好了，120 行。', turnSeq: 1 }] }); await s.saveSession(done);
  const record = await s.LiveTalkHooks.lineProgress('zh'); assert.deepEqual(record.record.map(row => [row.name, row.done]), [['三张表', true]], record.text); assert.match(record.text, /做完了/);
  const l = await line(t, { answer: (turn, says) => { if (!turn.results.length) { says.call('ask_progress'); says.done(); return; } assert.match(turn.results[0], /三张表/); says.words('三张表已经做完了。'); says.done(); } });
  await say(l); await l.when('over', 2); assert.equal(l.got('words').map(one => one.text).join(''), '三张表已经做完了。'); assert.equal(l.got('unfounded').length, 0); assert.equal(l.got('call').length, 0, 'the page has nothing to do with it');
  assert.deepEqual(l.got('over').map(one => one.more), [true, false], 'the first answer only asked, the page waits for the next one');
  const two = [{ name: '三张表', done: true, said: '合好了，120 行，给老王的邮件也发出去了。' }, { name: '产品页翻译', done: false, said: '' }], of = (text, record = two) => s.LiveTalkHooks.lineFounded(s.LiveTalkHooks.lineClaims(text, true), record);
  for (const [text, yes] of [['三张表已经做完了。', true], ['三张表那件，已经做完了。', true], ['给老王的邮件也发出去了。', true], ['产品页翻译做完了。', false], ['都做完了。', false], ['翻译写好了。', false], ['合同已经寄出去了。', false]]) assert.equal(of(text), yes, text);
  const three = [...two, { name: '周报', done: true, said: '' }];
  for (const [text, yes] of [['两件做完了，一件还在做。', true], ['有两件做好了。', true], ['目前完成了两件。', true], ['三件都做完了。', false], ['做完了一件。', true], ['Two are done, one is still running.', true], ['Two of them are done.', true], ['Three are done.', false], ['周报做完了。', true], ['这两件做完了。', true], ['两个都改好了。', true], ['Both are done.', true], ['一件做完了，就是产品页翻译。', false], ['一件事做完了：产品页翻译。', false], ['有一件做完了，是周报。', true], ['两件做完了，剩下的是产品页翻译。', true], ['One is done: 产品页翻译.', false]]) assert.equal(of(text, three), yes, text);
  for (const text of ['一件做完了，', '一件做完了，就是产品页', '标题改好了，我会来告']) assert.equal(s.LiveTalkHooks.lineClaims(text, false, () => true), 'wait', 'which one, it has not said yet'); const began = Date.now(); for (const end of ['', '呀', '了呀']) s.LiveTalkHooks.lineFounded({ clause: '刚'.repeat(60) + end, sentence: '' }, three); assert.ok(Date.now() - began < 200);
  const all = (text, record) => s.LiveTalkHooks.lineClaims(text, true, one => s.LiveTalkHooks.lineFounded(one, record));
  assert.equal(all('周报做完了，产品页翻译也做完了。', three).clause, '产品页翻译也做完了', 'every claim is looked at, not only the first'); assert.equal(all('周报做完了，三张表也做完了。', three), '');
  assert.equal(of('都做完了。', [two[0]]), true); assert.equal(of('合同已经寄出去了。', [two[0]]), false, 'something else than what is done'); assert.equal(of('都做完了。', []), false); assert.equal(of('都做完了。', null), false);
});

test('taken back before the answer has begun: it is cut off when it does, and the next sentence gets its own', async t => {
  let first = null; const l = await line(t, { answer: (turn, says) => { if (turn.ms > 350) { says.words('现在'); says.done(); } else first = says; }, late: 60 });
  await say(l); await l.act('cancel'); await wait(() => first); await wait(() => l.fake.types().includes('response.cancel')); first.words('旧的'); first.call('start_work', { what: 'x' }); await say(l, 400); await wait(() => l.got('words').length);
  assert.equal(l.got('words').map(one => one.text).join(''), '现在'); assert.deepEqual(l.got('call'), []); assert.deepEqual(l.got('answer').map(one => one.turn), [2]);
});

test('the next sentence before the last one is through with its tool: one answer each, and the old result is not spoken about', async t => {
  const l = await line(t, { answer: (turn, says) => { if (turn.ms > 350) { says.words('四点。'); says.done(); return; } if (turn.results.length) { says.words('好，交过去了。'); says.done(); return; } says.call('add_request', { what: 'x' }); says.done(); } });
  await say(l); const call = await l.when('call'); await say(l, 400); await wait(() => l.got('words').length); await l.act('result', { id: call.id, became: 'given' }); await wait(() => l.fake.types().includes('conversation.item.create')); await new Promise(done => setTimeout(done, 60));
  assert.equal(l.got('words').map(one => one.text).join(''), '四点。'); assert.deepEqual(l.got('unfounded'), []); assert.equal(l.fake.types().filter(type => type === 'response.create').length, 2);
});

test('two sentences with open tools: the second one is answered as soon as its own is there', async t => {
  const l = await line(t, { answer: (turn, says) => { if (turn.results.length) says.words('第二句的回答'); else says.call('add_request', { what: 'x' }); says.done(); } });
  await say(l); await l.when('call'); await say(l, 400); const second = (await wait(() => l.got('call')[1])); await l.act('result', { id: second.id, became: 'none' }); await wait(() => l.got('words').length); assert.equal(l.got('words').map(one => one.text).join(''), '第二句的回答');
});

test('after a request that was refused, the next sentence has its answer', async t => {
  const l = await line(t, { refuses: turn => turn.ms <= 350, answer: (_turn, says) => { says.words('四点。'); says.done(); } });
  await say(l); await l.when('wrong'); await say(l, 400); await l.when('over'); await say(l, 400); await l.when('over', 2); assert.equal(l.got('words').map(one => one.text).join(''), '四点。四点。');
});

test('doubao: what the last sentence asked for comes back after the next one was said: that one keeps its answer', async t => {
  let second = null; const l = await line(t, { kind: 'doubao', answer: (turn, says) => { if (turn.results.length) { says.words('旧的'); says.done(); return; } if (turn.ms > 350) { second = says; return; } says.call('add_request', { what: 'x' }); says.done(); } });
  await say(l); const call = await l.when('call'); await say(l, 400); await wait(() => second); await l.act('result', { id: call.id, became: 'given' }); second.words('四点。'); second.done(); await wait(() => l.got('words').length); await new Promise(done => setTimeout(done, 60));
  assert.equal(l.got('words').map(one => one.text).join(''), '四点。'); assert.deepEqual(l.got('over').map(one => one.more), [true, false], 'the older call is not one of this answer');
});

test('it has read the record and still says a wrong "done": cut, and the page knows that it had looked', async t => {
  const l = await line(t, { answer: (turn, says) => { if (!turn.results.length) says.call('ask_progress'); else says.words('合同已经寄出去了。'); says.done(); } });
  await say(l); const cut = await l.when('unfounded'); assert.deepEqual([cut.why, cut.read], ['done', true]);
});

/* what the fifth look found */

test('who says that something is done: friendly words after it change nothing, the world and honest words are left alone', () => {
  const says = text => { const got = s.LiveTalkHooks.lineClaims(text, true); return got?.clause ?? got; };
  for (const text of ['标题已经改短了，你再看看。', '文件删了，就这样。', '邮件发出去了，你就放心吧。', '你要的翻译发过去了。', '你要的表做好了。', '要删的都删了。', '我查了一下，三张表做完了。', 'The email was sent.', "It's been sent to Bob.", 'Ruyi sent it.', 'The title is changed, I will keep an eye on it.', "I've sent it by email.", 'Your report has been sent by email.', 'Your report was sent by email.', 'I shortened the title by two words.', 'I resized it to 1920 by 1080.', 'The invoice was paid by credit card.', 'The payment was made in full.', 'The issue was closed on Monday.', 'The file was created in Excel.', 'The summary was written by Ruyi.', '我把不用的文件都删了。', '不用的文件都删掉了。', '没用的都清了。', '删掉了不用的文件。', '标题改好了，跟你说一声。']) assert.ok(says(text), text);
  for (const text of ['改完了，我会告诉你。', '做完了我跟你说一声。', '我查了一下。', '你要的是哪一份？', 'Sorry, I missed that.', 'I tried, but nothing came back.', 'I climbed a hill yesterday.', 'Python was developed by Guido van Rossum.', 'Penicillin was discovered in 1928.', 'He wrote it around 1600.', 'The flight was delayed.', 'Well put.', 'The tower was completed in 1889.', 'The museum is closed on Mondays.', 'Tofu is made from soy beans.', 'She has written three novels.', 'The wall was built in the 7th century.', 'They moved to Berlin.', 'I checked, nothing is there.', 'The bridge was opened in 1932 by the king.', 'Hamlet was written by Shakespeare.', '我不确定之前的邮件发出去了。', '不确定之前的邮件发出去了。', '我没看到之前的邮件发出去了。', '没有把旧的文件删了。', '我不会把你的文件删了。', '我不会删旧的文件了。', '改好了，我会跟你说一声。']) assert.equal(says(text), '', text);
});

test('a number of things that are done: no name of one that still runs, before or after it, unless it is said that it runs', () => {
  const row = (name, done) => ({ name, done, said: '' }), zh = [row('三张表', true), row('周报', true), row('产品页翻译', false)], en = [row('Weekly report', true), row('Invoice', true), row('Product page', false)];
  const stands = (text, record = zh, question = '') => !s.LiveTalkHooks.lineClaims(text, true, one => s.LiveTalkHooks.lineFounded(one, record, question));
  for (const text of ['产品页翻译、周报，这两件做完了。', '产品页翻译，这一件做完了。', '两件做完了，周报和产品页翻译。', '两件做完了，分别是周报、产品页翻译。', '一件做完了，就是产品页。', '周报和产品页翻译都做完了。', '两件做完了，一件是周报，还有产品页翻译。', '一件做完了，是刚才说的产品页翻译。', '一件做完了，就是产品页翻译那件。', '三张表做完了，产品页翻译也是。', '两件做完了，是周报和产品页翻译这两个任务。', '周报和产品页，都做完了。', '周报和产品页都做完了。', '卡片删了。', '停车费付了。', '停车位订好了。']) assert.equal(stands(text), false, text);
  for (const text of ['两件做完了，是周报和三张表。', '周报、三张表，这两件做完了。', '两件做完了，产品页翻译在跑。', '两件做完了，产品页翻译进行中。', '两件做完了，产品页翻译在等你。', '两件做完了，产品页翻译停下了。', '两件做完了，产品页翻译需要你看一下。', '两件做完了，剩下产品页翻译。', '产品页翻译停下了。', '我查了一下，两件做完了。']) assert.equal(stands(text), true, text);
  assert.equal(stands('周报整理好了。', [row('周报', true), row('整理发票', false)]), true, 'the verb is no part of a name'); assert.equal(stands('周报和整理发票都做完了。', [row('周报', true), row('整理发票', false)]), false); assert.equal(stands('周报和翻译都做好了。', [row('周报', true), row('翻译合同', false)]), false);
  for (const text of ['Product page and weekly report, both are done.', 'Two are done: the weekly report and the product page.', 'The weekly report is done, the product page too.', 'The weekly report and the product page are done.']) assert.equal(stands(text, en), false, text);
  for (const how of ['is running', 'is stopped', 'is waiting for you', 'is in progress', 'needs you', 'also needs your review']) assert.equal(stands(`Two are done, the product page ${how}.`, en), true, how);
  for (const name of ['还款提醒', '其他事项', '准备会议材料', '能耗报表', '停车费报销']) { const record = [row('周报', true), row(name, false)]; assert.equal(stands(`一件做完了，是${name}。`, record), false, name); assert.equal(stands(`一件做完了，${name}还在做。`, record), true, name); }
  assert.equal(stands('做完了。', zh, '三张表做完了吗'), true, 'the question names it'); for (const question of ['', '产品页翻译做完了吗', '周报和产品页翻译做完了吗', '把周报发给老王', '周报发给老王，好吗？', '帮我把周报发给老王，怎么样？']) assert.equal(stands('做完了。', zh, question), false, question); for (const question of ['请问周报做完了吗？', '周报弄好了没', '周报进度怎么样']) assert.equal(stands('做完了。', zh, question), true, question); assert.equal(stands('都做完了。', zh, '周报做完了吗，其他的呢'), false, 'all of them');
});

test('"handed over" with no tool, and a question or a kind word after it', async t => {
  const says = async text => { const l = await line(t, { answer: (_turn, says_) => { says_.words(text); says_.done(); } }); await say(l); await wait(() => l.got('unfounded').length || l.got('over').length); return l.got('unfounded')[0]?.why || ''; };
  for (const text of ['我已经交给它了，可以吗？', '好的，马上改，还有别的要改的吗？', '没问题，已经交给它了，不用担心。', "Okay, passed it on. Anything else?"]) assert.equal(await says(text), 'handed', text);
  for (const text of ['我帮你发给老王，对吗？', "I'll send it to Tom, is that right?", '我帮你改标题，还是改正文？', '要不要我帮你安排？', '会议安排在下午三点。', 'I have not passed it on.']) assert.equal(await says(text), '', text);
});

const withRecord = async (found, run) => { const own = s.LiveTalkHooks.lineProgress; s.LiveTalkHooks.lineProgress = found; try { await run(); } finally { s.LiveTalkHooks.lineProgress = own; } };
const RECORD = { text: '[]', record: [{ name: '周报', done: true, said: '' }, { name: '产品页翻译', done: false, said: '' }] };
test('one thing is done as it says, the next one not: the sound of that is held back until it is known', async t => {
  await withRecord(async () => RECORD, async () => {
    const l = await line(t, { answer: (turn, says) => { if (!turn.results.length) { says.call('ask_progress'); says.done(); return; } says.words('周报做完了。'); says.sound(20); says.words('产品页翻译也做完了'); says.sound(20); says.words('。'); says.sound(20); says.done(); } });
    await say(l); await l.when('unfounded'); assert.equal(l.got('sound').length, 1);
  });
});

test('the words of the question count for a bare "done": of this sentence, not of the last one', async t => {
  await withRecord(async () => RECORD, async () => {
    const l = await line(t, { heard: ms => (ms > 350 ? '那个做完了吗' : '周报做完了吗'), answer: (turn, says) => { if (!turn.results.length) says.call('ask_progress'); else says.words('做完了。'); says.done(); } });
    await say(l); await l.when('over', 2); assert.equal(l.got('words').map(one => one.text).join(''), '做完了。'); assert.deepEqual(l.got('unfounded'), []);
    await say(l, 400); await l.when('unfounded'); assert.equal(l.got('unfounded').length, 1);
    const late = await line(t, { heard: ms => (ms > 350 ? { text: '那个做完了吗', after: 900 } : { text: '周报做完了吗', after: 250 }), answer: (turn, says) => { if (turn.ms > 350) { says.call('ask_progress'); says.done(); } else if (turn.results.length) setTimeout(() => { says.words('做完了。'); says.done(); }, 400); } });
    await say(late); await say(late, 400); await late.when('unfounded'); assert.deepEqual(late.got('heard').map(one => one.text), ['周报做完了吗'], 'the words of the first one came after the second one had ended');
  });
});

test('the record comes after the next sentence has ended: it was not read for that one', async t => {
  let give; await withRecord(() => new Promise(done => { give = done; }), async () => {
    const l = await line(t, { answer: (turn, says) => { if (turn.results.length) return; if (turn.ms > 350) { setTimeout(() => { says.words('周报做完了。'); says.done(); }, 80); return; } says.call('ask_progress'); says.done(); } });
    await say(l); await wait(() => give); await say(l, 400); give(RECORD); const cut = await l.when('unfounded'); assert.deepEqual([cut.why, cut.read], ['done', undefined]);
  });
});

test('a cancel that came too late is refused, in whatever words: the next answers keep their sentences', async t => {
  const l = await line(t, { late: 400, answer: (turn, says) => { says.words(turn.ms > 450 ? '三' : turn.ms > 350 ? '二' : '一'); says.done(); } });
  await say(l, 300); await l.act('cancel'); await say(l, 400); await l.act('cancel'); await say(l, 500); await wait(() => l.got('words').length); await wait(() => l.got('wrong').length); await new Promise(done => setTimeout(done, 100));
  assert.ok(l.got('wrong').length, 'it was refused'); assert.deepEqual(l.got('words').map(one => one.text), ['三']);
});

test('the service refuses a second answer while one is under way: that of the last sentence is not taken for this one', async t => {
  // The first answer begins 600 ms after its sentence: the second sentence has to be over by then, also on a busy computer.
  const l = await line(t, { late: 600, refuses: turn => turn.ms > 350 && { code: 'conversation_already_has_active_response', message: 'Conversation already has an active response' }, answer: (_turn, says) => { says.words('旧的'); says.call('start_work', { what: 'x' }); says.done(); } });
  await say(l, 300); await say(l, 400); await l.when('wrong'); await new Promise(done => setTimeout(done, 800)); assert.deepEqual([...l.got('words'), ...l.got('call')], []);
});

test('protection is switched on, or another service or none is chosen: not one more piece of sound goes out', async t => {
  for (const change of [config => { config.liveTalkService = 'off'; }, config => { config.liveTalk = false; }, config => { config.privacyModeV1 = 'enhanced'; }, config => { config.providers[0].apiKey = 'another'; }]) {
    const l = await line(t, {}); await l.when('ready'); await l.act('begin'); assert.equal((await l.sound(200)).status, 200); const before_ = l.fake.sound();
    const config = structuredClone(await s.readConfig()); change(config); await s.writeConfig(config); assert.equal((await l.sound(200)).status, 410, String(change)); assert.equal((await l.when('shut')).why, 'changed'); assert.equal((await l.act('finish', { turn: 1 })).status, 410); assert.equal(l.fake.sound(), before_);
  }
});

test('speaking on, or "stop": silent, and what was asked for in that answer is not done', async t => {
  const l = await line(t, { answer: (turn, says) => { if (turn.ms > 350) { says.words('现在'); says.done(); return; } if (turn.results.length) return; says.words('我'); says.call('start_work', { what: 'x' }); says.words('这就'); } });
  await say(l); await l.when('call'); await l.act('cancel'); await wait(() => l.fake.types().includes('response.cancel'));
  const before_ = l.fake.types().length; await wait(() => l.fake.types().includes('conversation.item.create')); assert.match(l.fake.received.find(one => one.type === 'conversation.item.create').item.output, /没有做/); assert.ok(before_);
  assert.equal(l.fake.types().filter(type => type === 'response.create').length, 1, 'it is not asked to speak'); assert.equal((await l.act('result', { id: l.got('call')[0].id, became: 'given' })).json.ok, false);
  await say(l, 400); await wait(() => l.got('words').some(one => one.text === '现在')); assert.ok(l.got('words').some(one => one.text === '现在'));
});

test('the service refuses, is silent, or goes away: it is said, and the line is shut', async t => {
  const no = await line(t, { refuse: 401 }); const shut = await no.when('shut'); assert.equal(shut.why, 'failed'); assert.ok(!JSON.stringify(shut).includes('secret')); await no.when('ended'); assert.equal((await no.act('begin')).status, 410);
  const lost = await line(t, { answer: (_turn, says) => { says.words('嗯'); } }); await say(lost); await lost.when('words'); lost.fake.drop(); assert.equal((await lost.when('shut')).why, 'lost');
  const off = await line(t, {}, { liveTalk: false }); assert.equal(off.status, 409); assert.equal((await line(t, {}, { liveTalkService: 'off' })).status, 409); assert.equal((await line(t, {}, { privacyModeV1: 'enhanced' })).status, 409);
});

test('a page that is gone, and a second line, shut the first one', async t => {
  const one = await line(t, {}); await one.when('ready'); one.stop.abort(); await wait(() => one.call('/act', { line: one.first.id, act: 'begin' }).then(got => got.status === 410)); assert.equal((await one.act('begin')).status, 410);
  const two = await line(t, {}); const three = await line(t, {}); assert.equal((await two.when('shut')).why, 'replaced'); assert.equal((await three.act('begin')).status, 200);
});

test('the page: a sentence goes on behind a pause, and the syllable it went on with is part of it', async () => {
  const { createTalkLine } = await import(pathToFileURL(path.resolve(__dirname, '../../ruyi-workbench/app/public/js/talk-line.js')).href);
  const log = [], voice = { expect() {}, hush() {}, clear() {}, play() {}, playing: () => false }, l = createTalkLine({ voice, open: (_history, on) => { setTimeout(() => on({ type: 'line', id: 'L' }), 5); return new Promise(() => {}); }, sound: async (_id, bytes) => { log.push(bytes.byteLength); }, act: async (_id, act) => { log.push(act); }, on: { trouble() {}, words() {}, over() {}, call() {}, unfounded() {} } });
  l.begin(); l.feed(new Float32Array(3200)); l.finish(); l.feed(new Float32Array(1280)); l.cancel(); l.begin(true); l.feed(new Float32Array(3200)); l.finish(); await l.idle();
  assert.deepEqual(log, ['begin', 6400, 'finish', 'cancel', 'begin', 8960, 'finish']); log.length = 0;
  l.feed(new Float32Array(1280)); l.begin(); l.feed(new Float32Array(3200)); l.finish(); await l.idle(); assert.deepEqual(log, ['begin', 6400, 'finish'], 'what came behind the last sentence is no part of the next');
});

test('the page: the line is shut, and what still waited to be sent is not sent', async () => {
  const { createTalkLine } = await import(pathToFileURL(path.resolve(__dirname, '../../ruyi-workbench/app/public/js/talk-line.js')).href);
  let slow = false; const log = [], opens = []; const voice = { expect() {}, hush() {}, clear() {}, play() {}, playing: () => false }, l = createTalkLine({ voice, open: (_history, on) => new Promise(done => opens.push({ on, done })), sound: async (id, bytes) => { log.push(id + ' ' + bytes.byteLength); }, act: async (id, act) => { log.push(id + ' ' + act); if (id === 'B' && act === 'begin' && slow) await new Promise(() => {}); }, on: { trouble: code => log.push('trouble ' + code), words() {}, over() {}, call() {}, unfounded() {} } });
  const speak = () => { l.begin(); l.feed(new Float32Array(3200)); l.finish(); }, rest = () => new Promise(done => setTimeout(done, 20));
  speak(); l.shut(); assert.equal(l.on, false); await rest(); opens[0].on({ type: 'line', id: 'A' }); await rest(); assert.deepEqual(log, ['A shut'], 'it had no name yet'); log.length = 0;
  speak(); assert.equal(opens.length, 2); opens[1].on({ type: 'line', id: 'B' }); await rest(); assert.deepEqual(log, ['B begin', 'B 6400', 'B finish'], 'the next one is a line of its own'); log.length = 0; speak(); l.shut(); await rest(); assert.deepEqual(log, ['B shut']); opens[1].done(); await rest(); assert.deepEqual(log, ['B shut']); log.length = 0;
  slow = true; speak(); opens[2].on({ type: 'line', id: 'B' }); await rest(); l.shut(); speak(); opens[3].on({ type: 'line', id: 'C' }); await rest(); assert.deepEqual(log, ['B begin', 'B shut', 'C begin', 'C 6400', 'C finish'], 'a request that hangs holds up its own line only');
  l.shut(); await rest(); log.length = 0; speak(); opens[4].on({ type: 'line', id: 'B' }); await rest(); opens[4].on({ type: 'shut', why: 'closed 1006' }); speak(); opens[5].on({ type: 'line', id: 'D' }); await rest(); assert.deepEqual(log, ['B begin', 'trouble closed 1006', 'D begin', 'D 6400', 'D finish'], 'also when the service has shut that line');
});

test('the page: in order, a new line with what was said before, and pieces that wait while somebody speaks', async () => {
  const { createTalkLine, createTalkVoice } = await import(pathToFileURL(path.resolve(__dirname, '../../ruyi-workbench/app/public/js/talk-line.js')).href);
  const log = [], started = [], changes = []; let tell, end, time = 0;
  class Context { get currentTime() { return time; } state = 'running'; createBuffer(_c, length) { return { length, copyToChannel() {} }; } createBufferSource() { const one = { connect() {}, start: at => started.push(at), stop() { log.push('silent'); } }; return one; } }
  const voice = createTalkVoice({ Context, changed: on => changes.push(on) });
  const l = createTalkLine({ voice, open: (history, on) => { log.push('open ' + history.map(one => one.text)); tell = on; setTimeout(() => on({ type: 'line', id: 'L' }), 5); return new Promise(done => { end = done; }); }, sound: async (id, bytes) => { await new Promise(done => setTimeout(done, 5)); log.push(id + ' ' + bytes.byteLength); }, act: async (id, act, more) => { log.push(act + (more ? ' ' + (more.became || more.turn) : '')); },
    on: { call: one => log.push('call ' + one.name), words: text => log.push('says ' + text), over: () => log.push('over'), trouble: code => log.push('trouble ' + code), unfounded: () => log.push('unfounded') } });
  l.begin(); l.feed(new Float32Array(3200)); l.feed(new Float32Array(100)); assert.equal(l.finish(), true); await l.idle(); assert.deepEqual(log, ['open ', 'begin', 'L 6400', 'L 200', 'finish 1']); log.length = 0;
  const second = Buffer.alloc(48000, 1).toString('base64');
  tell({ type: 'answer', turn: 7 }); tell({ type: 'sound', audio: second }); tell({ type: 'call', turn: 7, name: 'stop' }); assert.deepEqual([started.length, log.length], [0, 0], 'an answer to something else');
  tell({ type: 'heard', text: '把标题改短' }); tell({ type: 'answer', turn: 1 }); tell({ type: 'sound', audio: second }); tell({ type: 'sound', audio: second }); assert.deepEqual(started.map(at => at.toFixed(2)), ['0.04', '1.04'], 'without a gap'); assert.equal(voice.playing(), true);
  assert.ok(voice.hush()); assert.equal(voice.playing(), false); tell({ type: 'sound', audio: second }); assert.equal(started.length, 2, 'it waits'); voice.resume(); assert.equal(started.length, 5, 'a knock: it goes on with what was not heard'); assert.deepEqual(changes, [true, false, true]);
  tell({ type: 'words', text: '交过' }); tell({ type: 'words', text: '去了' }); tell({ type: 'over', more: true }); assert.ok(!log.includes('over'), 'it speaks on'); tell({ type: 'over' }); log.length = 0; tell({ type: 'shut', why: 'idle' }); assert.equal(l.on, false); assert.deepEqual(log, ['trouble idle'], 'js/talk.js knows that this is none'); log.length = 0; assert.match(l.saying(), /交过去了/);
  tell({ type: 'answer', turn: -1 }); const sounds = started.length; tell({ type: 'sound', audio: second }); tell({ type: 'words', text: '旧的' }); assert.equal(started.length, sounds, 'an answer that was taken back is not heard'); assert.doesNotMatch(l.saying(), /旧的/); l.begin(); await l.idle(); assert.equal(log[0], 'open 把标题改短,交过去了,交过去了', 'the next one knows what was said'); l.answer('c', 'given'); await l.idle(); assert.equal(log.at(-1), 'result given');
  l.finish(); await l.idle(); tell({ type: 'answer', turn: 2 }); tell({ type: 'sound', audio: second }); assert.equal(voice.playing(), true); tell({ type: 'unfounded', why: 'done' }); assert.equal(voice.playing(), false); assert.equal(log.at(-1), 'unfounded'); tell({ type: 'shut', why: 'lost', code: 'closed 1006' }); assert.equal(log.at(-1), 'trouble closed 1006'); end();
});
