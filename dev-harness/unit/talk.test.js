'use strict';
// Live talk: what becomes of a sentence. The microphone, the voice, the page and the ways out are stand-ins that write down what they were told.
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
let createTalk;
before(async () => { ({ createTalk } = await import(pathToFileURL(path.resolve(__dirname, '../../ruyi-workbench/app/public/js/talk.js')).href)); });

const ROWS = [{ sessionId: 'a', name: '三张表', mark: 'done', says: '', turn: 3 }, { sessionId: 'b', name: '产品页翻译', mark: 'run', says: '', turn: 5 }];
function page({ taken, config = {}, local = true, cloud = false, place = { kind: 'thread', id: 'a', title: '三张表' }, aimed = { to: 'here' }, waits = '', letGo = false, fails = false, reads = '', hands = '', service = false, opens = async () => {}, unsaid } = {}) {
  const log = [], timers = []; let takes = null, time = 1e6, front = true, reading = reads, on = null, ear_ = null, answers = null, rows = ROWS.map(row => ({ ...row })), line = null, words = '', edge = null, ways = null, kept = '', last = 'before', rang = '';
  const wire = Object.fromEntries(['begin', 'feed', 'drop', 'cancel', 'answer', 'shut'].map(name => [name, (...args) => { log.push(['line ' + name, ...args.map(arg => (arg?.length > 9 ? arg.length : arg))]); }])); wire.finish = () => { log.push(['line finish']); return true; };
  const out = name => (...args) => { log.push([name, ...args]); if (fails) throw Object.assign(new Error('refused'), { status: 409 }); };
  const it = createTalk({ config: () => ({ liveTalk: true, liveTalkWay: 'live', liveTalkName: '如意', liveTalkUnnamed: 'look', liveTalkAloud: 'results', ...config }),
    ears: (isLocal, events) => { on = events; log.push(['ear', isLocal]); let open = false; ear_ = { open: async () => { await opens(); open = true; log.push(['open mic']); }, get on() { return open; }, mute: () => { if (open) log.push(['mute']); open = false; }, shut: () => { open = false; log.push(['shut']); }, hold: () => log.push(['hold']), release: () => log.push(['release']), speaking: false, guard: false }; return ear_; },
    ear: async () => ({ local, name: '如意', sounds: { signs: ['如茹', '意义'], latin: 'ruyi' }, line: service ? '千问' : '' }), others: yes => log.push(['others', yes]),
    line: () => wire, cloud: () => cloud, place: () => place, rows: () => rows, waits: () => waits, hands: to => hands === to.id,
    here: async words_ => { out('here')(words_); await taken?.(); }, other: async (id, words_, more) => { if (more?.no) log.push(['no']); out('other')(id, words_); }, steward: (words_, fresh, took_) => { takes = took_; out('steward')(words_, fresh); return Promise.resolve(answers ? answers() : { say: '好的。都在跑。第三句。第四句。' }); },
    aim: async body => { log.push(['aim', body.message, body.sessionId || '', body.sure]); return typeof aimed === 'function' ? aimed() : aimed; }, quiet: async again => { log.push(['quiet']); if (again) log.push(['again']); return letGo; },
    reader: { reading: () => Boolean(reading), heard: () => reading || rang, hush: () => { const was = reading; reading = ''; if (was) log.push(['hush']); return was ? { was } : null; }, resume: mark => { reading = mark.was; log.push(['resume']); }, words: text => { reading = text; log.push(['say', text]); }, answer: (key, n) => { reading = key; log.push(['read', key, n]); }, last: () => last },
    face: { edge: info => { edge = info; }, words: (text, { pale } = {}) => { if (text !== null) words = text; edge && (edge.pale = pale); }, note: says => { line = says; }, targets: (all, pick) => { ways = { all, pick }; }, keep: (text, half) => { kept = text; log.push(half ? ['box', text, half] : ['box', text]); } },
    t: (key, args) => key + (args?.name ? ':' + args.name : args?.words ? ':' + args.words : ''), front: () => front, now: () => time, later: (run, ms) => { const one = { run, at: time + ms }; timers.push(one); return one; }, drop: one => { const i = timers.indexOf(one); if (i >= 0) timers.splice(i, 1); },
    keep: yes => log.push(['keep', yes]), setup: () => log.push(['setup']), unsaid, open: id => log.push(['open', id]), show: id => log.push(['show', id]) });
  const settle = async () => { for (let i = 0; i < 8; i += 1) await new Promise(done => setImmediate(done)); };
  let id = 0;
  return { it, log, settle, get takes() { return takes; }, get line() { return line; }, get words() { return words; }, get edge() { return edge; }, get ways() { return ways; }, get kept() { return kept; },
    set place(next) { place = next; }, set front(next) { front = next; }, set rows(next) { rows = next; }, set last(next) { last = next; }, set service(next) { service = next; }, set waits(next) { waits = next; }, set steward(next) { answers = next; }, set aimed(next) { aimed = next; }, set reading(next) { reading = next; }, set rang(next) { rang = next; }, get ear() { return ear_; },
    async say(text, { partial = null, ...more } = {}) { const one = { id: id += 1, at: time, ...more }; on.start(one); on.sound(one, new Float32Array(100)); if (partial !== null) on.words(one, partial, { settled: true }); on.end(one, text); await settle(); return one; },
    get clocks() { return timers.filter(Boolean).length; }, events: () => on, async pass(ms) { time += ms; for (const one of timers.splice(0).filter(one_ => { if (one_.at <= time) return true; timers.push(one_); return false; })) one.run(); await settle(); },
    press: async label => { const act = line.acts.find(one => one.label === label); line = null; act.run(); await settle(); }, did: name => log.filter(row => row[0] === name).map(row => row.slice(1)) };
}

test('a sentence is for the thread in view, after a look at it; on the page of the steward for him', async () => {
  const p = page(); await p.it.listen(); await p.say('把标题改短一点');
  assert.deepEqual(p.did('aim'), [['把标题改短一点', 'a', false]]); assert.deepEqual(p.did('here'), [['把标题改短一点']]);
  assert.equal(p.edge.to, '三张表'); assert.equal(p.edge.state, 'open'); assert.equal(p.words, '');
  const s = page({ place: { kind: 'steward', id: '', title: '' }, aimed: { to: 'steward' } }); await s.it.listen(); await s.say('今天都怎么样了');
  assert.deepEqual(s.did('steward'), [['今天都怎么样了', null]]); assert.equal(s.edge.to, 'talk.steward');
  assert.deepEqual(s.did('say'), [['好的。\n都在跑。\n第三句。']], 'three sentences, no more');
});

test('held: surely for the one that is written there, no model looks, and the microphone closes again', async () => {
  const p = page(); await p.it.hold(); assert.equal(p.edge.state, 'held'); assert.deepEqual(p.did('hold'), [[]]);
  const one = { id: 1, at: 1 }; p.events().start(one); p.it.release(); p.events().end(one, '再加一张图'); await p.settle();
  assert.deepEqual(p.did('aim'), []); assert.deepEqual(p.did('here'), [['再加一张图']]); assert.deepEqual(p.did('shut'), [[]]); assert.equal(p.edge, null);
});

test('without a recognizer of this computer it never goes on listening, holding still works', async () => {
  const p = page({ local: false, cloud: true }); assert.equal(await p.it.listen(), false); assert.equal(p.line.text, 'talk.onlyHeld'); assert.equal(p.it.on, false); assert.deepEqual(p.did('shut'), [[]]);
  let led = 0; const old = page({ local: false, cloud: true, unsaid: () => ({ name: '实时识别', run: () => { led += 1; } }) }); await old.it.listen(); assert.equal(old.line.text, 'talk.oldEar:实时识别', 'it is there, only its registration is old'); await old.press('talk.update'); assert.equal(led, 1);
  await p.it.hold(); assert.deepEqual(p.did('ear').at(-1), [false]); assert.deepEqual(p.did('hold'), [[]]);
  const none = page({ local: false }); await none.it.listen(); assert.deepEqual(none.did('setup'), [[]]); assert.deepEqual(none.did('ear'), []);
});

test('not for this thread: named, three seconds, then it goes there; before that nobody has heard of it', async () => {
  const p = page({ aimed: { to: 'thread', id: 'b', by: 'steward' } }); await p.it.listen(); await p.say('日文那版标题太长了');
  assert.equal(p.line.text, 'talk.willMoved:产品页翻译'); assert.deepEqual(p.did('other'), []); assert.deepEqual(p.did('say'), [['talk.sayTo:产品页翻译']]);
  await p.pass(2900); assert.deepEqual(p.did('other'), []); await p.pass(200); assert.deepEqual(p.did('other'), [['b', '日文那版标题太长了']]); assert.deepEqual(p.did('here'), []);

  for (const [how, what] of [['不对', null], ['停', null], ['talk.stay', 'here'], ['talk.no', null]]) {
    const q = page({ aimed: { to: 'thread', id: 'b', by: 'steward' } }); await q.it.listen(); await q.say('日文那版标题太长了');
    if (how.startsWith('talk.')) await q.press(how); else await q.say(how, { partial: how });
    await q.pass(5000); assert.deepEqual(q.did('other'), [], how); assert.deepEqual(q.did('here').length, what ? 1 : 0, how);
  }
  const other = page({ aimed: { to: 'thread', id: 'b', by: 'name' } }); await other.it.listen(); await other.say('产品页翻译，标题短一点'); await other.press('talk.other');
  assert.deepEqual(other.ways.all.map(row => row.kind + row.id), ['threada', 'steward', 'threadb', 'new']); other.ways.pick(other.ways.all[1]); await other.settle(); assert.deepEqual(other.did('steward').length, 1);
});

test('two threads fit: it asks, and nobody answers for the person', async () => {
  const p = page({ aimed: { to: 'ask', ids: ['a', 'b'], by: 'steward' } }); await p.it.listen(); await p.say('标题再短点'); assert.deepEqual(p.line.acts.map(act => act.label), ['三张表', '产品页翻译', 'talk.no']);
  await p.pass(17000); assert.equal(p.kept, '标题再短点'); assert.deepEqual([...p.did('here'), ...p.did('other')], []);
  const q = page({ aimed: { to: 'ask', ids: ['a', 'b'], by: 'steward' } }); await q.it.listen(); await q.say('标题再短点'); await q.press('产品页翻译'); assert.deepEqual(q.did('other'), [['b', '标题再短点']]);
});

test('for nobody: nothing happens, one can say that it was; after three of them only the name counts, a minute of quiet ends that', async () => {
  const p = page({ aimed: { to: 'nobody', by: 'steward' } }); await p.it.listen(); await p.say('晚上吃什么'); assert.equal(p.line.text, 'talk.notMine:如意'); assert.equal(p.words, '晚上吃什么');
  await p.pass(8100); assert.equal(p.words, '');
  await p.say('随便吧'); await p.say('那就吃面'); assert.equal(p.line.text, 'talk.stepsBack:如意'); assert.equal(p.edge.state, 'away');
  const looked = p.did('aim').length; await p.say('走吧走吧'); assert.equal(p.did('aim').length, looked, 'not even looked at'); assert.equal(p.words, '');
  await p.say('如意，把标题改短'); assert.deepEqual(p.did('aim').at(-1), ['把标题改短', 'a', true]);
  const q = page({ aimed: { to: 'nobody', by: 'steward' } }); await q.it.listen(); for (let i = 0; i < 3; i += 1) await q.say('晚上吃什么'); await q.pass(61000); q.it.touched(); await q.say('下一句'); assert.equal(q.did('aim').length, 4);
  const mine = page({ aimed: { to: 'nobody', by: 'steward' } }); await mine.it.listen(); await mine.say('这个颜色不行'); await mine.press('talk.itWas'); assert.deepEqual(mine.did('aim').at(-1), ['这个颜色不行', 'a', true]);
});

test('the name: another program is in front, or nobody has touched anything for two minutes', async () => {
  const p = page(); await p.it.listen(); p.front = false; p.it.paint(); assert.equal(p.edge.state, 'name');
  await p.say('把标题改短', { partial: '把标题' }); assert.deepEqual(p.did('aim'), []); assert.equal(p.words, '', 'nothing of it is shown');
  await p.say('茹意，把标题改短', { partial: '茹意，把标题' }); assert.deepEqual(p.did('here'), [['把标题改短']]);
  await p.say('再加粗'); assert.deepEqual(p.did('here').length, 2, 'for a minute no name is needed');
  await p.pass(61000); await p.say('这句不算'); assert.deepEqual(p.did('here').length, 2);
  await p.say('如意'); assert.equal(p.line.text, 'talk.yes'); await p.say('这句算'); assert.deepEqual(p.did('here').length, 3);
  const still = page(); await still.it.listen(); await still.pass(121000); await still.say('没人动过'); assert.deepEqual(still.did('aim'), []); still.it.touched(); await still.say('动过了'); assert.equal(still.did('aim').length, 1);
  const skips = page({ config: { liveTalkUnnamed: 'skip' } }); await skips.it.listen(); await skips.say('没叫名字'); assert.deepEqual(skips.did('aim'), []); await skips.say('如意，叫了'); assert.equal(skips.did('here').length, 1);
});

test('stop: silent at once, no model, no thread; mouse and keyboard are let go; the work goes on', async () => {
  const p = page({ reads: '第一句。第二句。', letGo: true }); await p.it.listen();
  const one = { id: 1, at: 1 }; p.events().start(one); assert.deepEqual(p.did('hush'), [[]], 'before a word is understood');
  p.events().words(one, 'Ting.', { settled: true }); await p.settle(); assert.deepEqual(p.did('quiet'), [[]]); assert.equal(p.line.text, 'talk.letGo');
  p.events().end(one, '停。'); await p.settle(); assert.deepEqual(p.did('quiet').length, 1, 'once'); assert.deepEqual([...p.did('aim'), ...p.did('here'), ...p.did('resume')], []);
  const q = page({ reads: '第一句。第二句。' }); await q.it.listen(); await q.say('别念了', { partial: '别念了' }); assert.equal(q.line.text, 'talk.silent'); await q.press('talk.readOn'); assert.deepEqual(q.did('resume'), [[]]);
  const none = page(); await none.it.listen(); await none.say('停'); assert.equal(none.line.text, 'talk.nothingToStop'); assert.deepEqual(none.did('here'), []);
  // another program is in front, nobody said the name, and Ruyi moves the mouse there
  const away = page({ letGo: true }); await away.it.listen(); away.front = false; await away.say('停', { partial: '停' }); assert.deepEqual(away.did('quiet'), [[]]); assert.equal(away.line.text, 'talk.letGo');
  const room = page(); await room.it.listen(); room.front = false; await room.say('停'); assert.equal(room.line, null, 'nothing to stop, and nobody spoke to it');
  // while it is being looked at
  let give; const late = page({ aimed: () => new Promise(done => { give = done; }) }); await late.it.listen(); await late.say('把标题改短'); await late.say('停', { partial: '停' }); give({ to: 'here' }); await late.settle(); assert.deepEqual(late.did('here'), []);
});

test('"stop" before the thread has taken the sentence: there is no turn yet that could be stopped, so it is said once more', async () => {
  let take; const p = page({ taken: () => new Promise(done => { take = done; }) }); await p.it.listen(); await p.say('把长清单都勾上'); assert.equal(p.did('here').length, 1);
  await p.say('停', { partial: '停' }); assert.equal(p.did('quiet').length, 1); take(); await p.settle(); assert.equal(p.did('quiet').length, 2);
  const q = page(); await q.it.listen(); await q.say('把长清单都勾上'); await q.say('停', { partial: '停' }); assert.equal(q.did('quiet').length, 1, 'once is enough when the thread has it');
  let refuse; const r = page({ taken: () => new Promise((_, no) => { refuse = no; }) }); await r.it.listen(); await r.say('把长清单都勾上'); await r.say('停', { partial: '停' }); refuse(new Error('x')); await r.settle(); assert.equal(r.did('quiet').length, 1, 'nobody has it, so there is nothing more to stop');
});

test('a stop is heard at once, whatever is on its way: also one whose words come only at the end', async () => {
  let give; const p = page({ letGo: true, aimed: () => new Promise(done => { give = done; }) }); await p.it.listen(); await p.say('点击保存'); assert.deepEqual(p.did('quiet'), []);
  await p.say('停'); assert.deepEqual(p.did('quiet'), [[]], 'while the sentence before it is still being looked at'); give({ to: 'here' }); await p.settle(); assert.deepEqual(p.did('here'), [], 'and that one goes nowhere'); assert.equal(p.did('quiet').length, 1, 'once');
  const q = page({ letGo: true }); await q.it.listen(); await q.say('停，打开表格', { partial: '停，打开' }); assert.deepEqual(q.did('quiet'), [[]]); assert.deepEqual(q.did('here'), [['打开表格']]);
  for (const text of ['如意，不要停', '如意别停', '如何急停']) { const r = page(); await r.it.listen(); await r.say(text, { partial: text }); assert.deepEqual(r.did('quiet'), [], text); assert.equal(r.did('here').length, 1, text); }
  const s = page(); await s.it.listen(); await s.say('停车场在哪里', { partial: '停' }); assert.deepEqual(s.did('here'), [['停车场在哪里']], 'the recognizer thought better of it');
});

test('the name and a stop in one breath, written as one word', async () => {
  for (const text of ['如意庭。', '如意停。', '如影婷。', '如意平。']) {
    const p = page({ letGo: true }); await p.it.listen(); await p.say(text); assert.deepEqual(p.did('quiet'), [[]], text); assert.deepEqual([...p.did('here'), ...p.did('aim')], [], text);      // another thread works
  }
  const idle = page(); idle.rows = [ROWS[0]]; await idle.it.listen(); await idle.say('如意庭在哪里'); assert.deepEqual(idle.did('quiet'), []);
});

test('the steward is busy and has not taken the sentence yet: a stop is said again when he takes it, and only then', async () => {
  const p = page({ place: { kind: 'steward', id: '', title: '' } }); p.steward = { queued: true }; await p.it.listen(); await p.say('如意，把草稿发出去'); assert.equal(p.did('steward').length, 1);
  await p.say('停', { partial: '停' }); assert.deepEqual(p.did('quiet'), [[]]); p.takes(); await p.settle(); assert.deepEqual(p.did('again'), [[]]); assert.equal(p.did('quiet').length, 2);
  const q = page({ place: { kind: 'steward', id: '', title: '' } }); q.steward = { queued: true }; await q.it.listen(); await q.say('如意，把草稿发出去'); q.takes(); await q.say('停', { partial: '停' }); assert.deepEqual(q.did('again'), [], 'he had it already');
});

test('what was only perhaps a stop is a word again when the sentence goes on', async () => {
  const p = page({ letGo: true }); await p.it.listen(); await p.say('听一下，看看有没有杂音', { partial: '听一下' });      // another thread works
  assert.deepEqual(p.did('quiet'), [[]]); assert.deepEqual(p.did('here'), [['听一下，看看有没有杂音']]);
  const q = page({ letGo: true }); await q.it.listen(); await q.say('等一下把标题改短', { partial: '等一下' }); assert.deepEqual(q.did('here'), [['把标题改短']], 'a clear one is taken out');
});

test('a voice hands over neither a window nor the mouse: it is told where to press', async () => {
  for (const text of ['可以', '交给你了', '好的，交给如意吧', '你用吧']) {
    const p = page({ hands: 'a' }); await p.it.listen(); await p.say(text); assert.equal(p.line.text, 'talk.giveByHand', text); assert.deepEqual([...p.did('aim'), ...p.did('here')], [], text); assert.deepEqual(p.did('say'), [['talk.giveByHand']]);
  }
  const named = page({ hands: 'a', config: { liveTalkWay: 'ask' } }); await named.it.listen(); await named.pass(200000); await named.say('如意，交给你了'); assert.equal(named.line.text, 'talk.giveByHand', 'by its name, also when nothing was heard of it before the end'); assert.deepEqual(named.did('here'), []);
  const p = page({ hands: 'a' }); await p.it.listen(); await p.say('把标题改短一点'); assert.equal(p.did('here').length, 1, 'anything else goes its way');
  for (const hands of ['', 'b']) { const q = page({ hands }); await q.it.listen(); await q.say('交给你了'); assert.equal(q.did('here').length, 1, 'here nothing waits'); }
});

test('somebody spoke and the recognizer does not answer: it may have been a stop, so the hands are let go, and that is said', async () => {
  for (const [letGo, said] of [[true, 'talk.deafLetGo'], [false, 'talk.deaf']]) {
    const p = page({ letGo, reads: '第一句。' }); await p.it.listen(); const one = { id: 90, at: 1 }; p.events().start(one); p.events().deaf(one); await p.settle();
    assert.deepEqual(p.did('quiet'), [[]]); assert.equal(p.line.text, said); assert.equal(p.did('hush').length, 1);
    p.events().end(one, '把标题改短一点'); await p.settle(); assert.deepEqual(p.did('here'), [['把标题改短一点']], 'understood late, it goes its way');
  }
  const late = page({ letGo: true }); await late.it.listen(); const one = { id: 91, at: 1 }; late.events().start(one); late.events().deaf(one); await late.settle(); late.events().end(one, '停。'); await late.settle();
  assert.equal(late.did('quiet').length, 2); assert.deepEqual(late.did('again'), [[]], 'the same stop, not another one after the person has said to go on');
  const idle = page({ letGo: true }); idle.rows = [ROWS[0]]; await idle.it.listen(); const two = { id: 92, at: 1 }; idle.events().start(two); idle.events().deaf(two); await idle.settle();
  assert.deepEqual(idle.did('quiet'), [], 'nothing works: there is nothing to let go of'); assert.equal(idle.line.text, 'talk.deaf');
});

test('after a stop it does not read on by itself', async () => {
  const p = page({ reads: '第一句。第二句。' }); await p.it.listen(); await p.say('', { partial: '停' }); assert.deepEqual(p.did('quiet'), [[]]); assert.deepEqual(p.did('resume'), []);
  await p.press('talk.readOn'); assert.equal(p.did('resume').length, 1, 'the button does');
});

test('a stop in other words, and what the recognizer makes of one: the latter only while something of Ruyi reads aloud or works', async () => {
  for (const text of ['别动', '先别动', '住手', '别弄了', '如意，别动']) { const p = page({ letGo: true }); await p.it.listen(); await p.say(text, { partial: text }); assert.deepEqual(p.did('quiet'), [[]], text); assert.deepEqual([...p.did('aim'), ...p.did('here')], [], text); }
  // Another thread works (b in ROWS), or nothing does.
  for (const text of ['停ing。', '助手。', '婷。', '平。', '如隐停。']) {
    const works = page({ letGo: true, place: { kind: 'thread', id: 'a', title: '三张表' } }); await works.it.listen(); await works.say(text, { partial: text }); assert.deepEqual(works.did('quiet'), [[]], text); assert.deepEqual(works.did('aim'), [], text);
    const rests = page(); rests.rows = [{ sessionId: 'a', name: '三张表', mark: 'done', says: '', turn: 3 }]; await rests.it.listen(); await rests.say(text, { partial: text }); assert.deepEqual(rests.did('quiet'), [], text);
    const reads = page({ reads: '第一句。第二句。' }); reads.rows = []; await reads.it.listen(); await reads.say(text, { partial: text }); assert.deepEqual(reads.did('quiet'), [[]], text);
  }
  // It opens the sentence: it stops, and what belongs to the word is not cut off from it.
  const p = page({ letGo: true }); await p.it.listen(); await p.say('别动，那个文件夹我自己来', { partial: '别动' }); assert.deepEqual(p.did('quiet'), [[]]); assert.deepEqual(p.did('here').map(row => row[0]), ['别动，那个文件夹我自己来']);
  const inside = page(); await inside.it.listen(); await inside.say('别动那个文件夹里的东西'); assert.deepEqual(inside.did('quiet'), []); assert.deepEqual(inside.did('here').map(row => row[0]), ['别动那个文件夹里的东西']);
  // Where a yes or no is waited for, it is a no besides.
  const asked = page({ waits: 'permission', letGo: true }); await asked.it.listen(); await asked.say('别动', { partial: '别动' }); assert.deepEqual(asked.did('quiet'), [[]]); assert.deepEqual([asked.did('no').length, asked.did('other').at(-1)], [1, ['a', '别动']]);
});

test('a stop under its own voice: the words in front of it are its own, and a scrap of words is given to nobody and not forgotten either', async () => {
  const READ = '第三季度的合计是一百二十万元。', p = page({ reads: READ }); await p.it.listen(); await p.say('120等一下。', { partial: '120等一下。' });
  assert.deepEqual(p.did('quiet'), [[]]); assert.deepEqual([...p.did('aim'), ...p.did('here'), ...p.did('resume')], []);
  const late = page({ reads: READ }); await late.it.listen(); await late.say('合计停一下把标题改短', { partial: '合计停一下' }); assert.deepEqual(late.did('here'), [['把标题改短']]);
  const q = page({ reads: READ }); await q.it.listen(); await q.say('白岁。', { silent: true }); assert.deepEqual([...q.did('aim'), ...q.did('here'), ...q.did('resume')], [], 'it stays silent'); assert.equal(q.words, '白岁。'); assert.deepEqual(q.line.acts.map(act => act.label), ['talk.itWas', 'talk.readOn']);
  await q.press('talk.readOn'); assert.deepEqual(q.did('resume'), [[]]);
  const asks = page({ reads: '要几张图？' }); await asks.it.listen(); await asks.say('两个'); assert.equal(asks.did('here').length, 1, 'an answer to a question is one');
});

test('keys, a fan, music: what the recognizer writes for them is no sentence, and the reading goes on', async () => {
  const p = page(); await p.it.listen(); for (const text of ['.', 'The.', 'I.']) await p.say(text); assert.deepEqual([...p.did('aim'), ...p.did('here')], []); assert.equal(p.words, '');
  const q = page({ reads: '标题已经改短了。' }); await q.it.listen(); await q.say('Yeah.', { partial: 'The.' }); assert.deepEqual(q.did('aim'), []); assert.deepEqual(q.did('resume'), [[]]);
  const asked = page({ reads: '要不要我把图也换掉？' }); await asked.it.listen(); await asked.say('嗯。'); assert.equal(asked.did('here').length, 1, 'behind a question it is an answer');
});

test('it is not called by what only sounded like a call at first, nor by its own voice', async () => {
  const p = page({ config: { liveTalkUnnamed: 'skip' } }); await p.it.listen(); await p.say('如意郎君在哪里', { partial: '如意。' }); assert.deepEqual([...p.did('aim'), ...p.did('here')], []);
  const q = page({ reads: '如意，你的表做好了。' }); await q.it.listen(); await q.say('如意，你的表做好了'); assert.deepEqual([...q.did('aim'), ...q.did('here')], []); assert.deepEqual(q.did('resume'), [[]]);
});

test('the recognizer is gone in the middle of a sentence: what had been heard of it stands in the box, with the reason', async () => {
  const p = page(); await p.it.listen(); const one = { id: 1, at: 1 }, on = p.events(); on.start(one); on.words(one, '把封面换成上次那张', { settled: false }); on.end(one, '', new Error('no answer')); await p.settle();
  assert.equal(p.kept, '把封面换成上次那张'); assert.equal(p.line.text, 'no answer'); assert.deepEqual([...p.did('aim'), ...p.did('here')], []);
  const q = page(); await q.it.listen(); const two = { id: 1, at: 1 }; q.events().start(two); q.events().words(two, '再把页码补上', { settled: false }); q.events().lost(Object.assign(new Error('x'), { status: 502 })); assert.equal(q.kept, '再把页码补上'); assert.equal(q.line.text, 'talk.lost'); assert.equal(q.it.on, false);
});

test('after a stop nothing begins to read again by itself, whatever the last hearing of it was', async () => {
  for (const [last, error] of [['', null], ['The.', null], ['', new Error('gone')]]) { const p = page({ reads: '标题已经改短了。' }); await p.it.listen(); const one = { id: 1, at: 1 }, on = p.events(); on.start(one); on.words(one, '等一下', { settled: true }); on.end(one, last, error); await p.settle(); assert.deepEqual(p.did('quiet'), [[]]); assert.deepEqual(p.did('resume'), [], String(error || last)); }
  const late = page(); await late.it.listen(); const one = { id: 1, at: 1 }, on = late.events(); on.start(one); on.words(one, '等一下', { settled: true }); on.words(one, '等一下，把标题改短', { settled: false }); on.end(one, '', new Error('gone')); await late.settle(); assert.equal(late.kept, '把标题改短', 'what was said behind it is not gone');
});

test('a stop is not behind the sentence before it: it counts when its words are there', async () => {
  let go; const p = page({ aimed: () => new Promise(done => { go = done; }) }); await p.it.listen(); await p.say('把标题改短'); await p.say('停'); assert.deepEqual(p.did('quiet'), [[]]); go({ to: 'here' }); await p.settle(); assert.deepEqual(p.did('here'), []); assert.equal(p.kept, '把标题改短');
  const named = page({ config: { liveTalkName: '停' } }); await named.it.listen(); await named.say('停。'); assert.deepEqual(named.did('quiet'), [[]], 'whatever its name is');
  const maybe = page({ reads: '合计是十二万元。' }); await maybe.it.listen(); await maybe.say('两瓶'); assert.deepEqual(maybe.did('quiet'), [[]]); assert.equal(maybe.words, '两瓶'); assert.deepEqual(maybe.line.acts.map(act => act.label), ['talk.itWas', 'talk.readOn']);
});

test('it began to read while a piece was open: how long that piece is says nothing about who it was', async () => {
  const p = page({ reads: '好的，已经改好了。' }); await p.it.listen(); const one = { id: 1, at: 1, voiceEnd: 40000 }, on = p.events(); on.start(one); p.reading = '好的，第三季度的合计是一百二十万。'; p.it.voice(true); on.end(one, '好的，第三季度'); await p.settle(); assert.deepEqual(p.did('aim'), []);
});

test('what begins to be read while somebody speaks is known, and an answer to a question is not thrown away as an echo', async () => {
  const p = page(); await p.it.listen(); const one = { id: 1, at: 1 }, on = p.events(); on.start(one); p.reading = '第三季度的合计是一百二十万元'; p.it.voice(true); on.end(one, '第三季度的合计是120万元'); await p.settle(); assert.deepEqual([...p.did('aim'), ...p.did('here')], []);
  const q = page({ reads: '你要第一个还是第三个？' }); await q.it.listen(); await q.say('第三个'); assert.equal(q.words, '第三个'); assert.ok(q.line.acts.some(act => act.label === 'talk.itWas')); assert.deepEqual(q.did('resume'), [[]], 'and it reads on');
});

test('the microphone is gone: no sentence twice, none without a trace, and the line to the service is shut', async () => {
  let go; const p = page({ aimed: () => new Promise(done => { go = done; }) }); await p.it.listen(); const one = { id: 1, at: 1 }, on = p.events(); on.start(one); on.words(one, '把标题', { settled: false }); on.end(one, '把标题改短'); await p.settle(); on.lost(new Error('x')); go({ to: 'here' }); await p.settle(); assert.equal(p.did('here').length, 1); assert.equal(p.kept, '');
  const q = page(); await q.it.listen(); const two = { id: 2, at: 1 }; q.events().start(two); q.events().words(two, '把标题', { settled: false }); q.events().lost(new Error('x')); q.events().late(two, '把标题改短'); assert.equal(q.kept, '把标题改短');
  const s = page({ service: true }); await s.it.listen(); const three = { id: 3, at: 1 }; s.events().start(three); s.events().sound(three, new Float32Array(50)); s.events().words(three, '做一张图', { settled: true }); s.events().pause(three); s.events().lost(new Error('x')); await s.settle(); assert.ok(s.did('line shut').length > 0); assert.equal(s.kept, '做一张图');
});

test('the third sentence that was for nobody stays on the page, too, and of two that wait for the line none is lost', async () => {
  const p = page({ aimed: { to: 'nobody' } }); await p.it.listen(); for (const text of ['晚上吃什么', '把窗户关一下', '明天几点开会']) await p.say(text); assert.equal(p.line.text, 'talk.stepsBack:如意'); assert.equal(p.words, '明天几点开会'); assert.deepEqual(p.line.acts.map(act => act.label), ['talk.itWas']);
  const q = page({ aimed: { to: 'thread', id: 'b', by: 'name' } }); await q.it.listen(); await q.say('产品页翻译，短一点'); q.aimed = { to: 'nobody' }; await q.say('今天真热'); await q.say('明天下雨'); assert.ok(q.did('box').some(row => row[0] === '今天真热')); await q.pass(3100); assert.equal(q.words, '明天下雨');
});

test('a name inside another word is looked at, and the whole sentence goes', async () => {
  const p = page({ config: { liveTalkUnnamed: 'skip' } }); await p.it.listen(); await p.say('如意叔叔到了'); assert.deepEqual(p.did('aim').at(-1).slice(0, 1), ['如意叔叔到了']); assert.equal(p.did('aim').at(-1)[2], false, 'not surely for it');
});

test('how loud its own voice is here is not known yet: three signs are few; to a question they are an answer, unless they are in it', async () => {
  const p = page({ reads: '标题已经改短了。' }); await p.it.listen(); await p.say('第三集', { above: 0 }); assert.deepEqual(p.did('here'), []); assert.equal(p.words, '第三集'); const known = page({ reads: '标题已经改短了。' }); await known.it.listen(); await known.say('第三集', { above: 2 }); assert.equal(known.did('here').length, 1);
  const q = page({ reads: '标题已经改短了，要图吗？' }); await q.it.listen(); await q.say('标'); assert.deepEqual(q.did('here'), []); assert.equal(q.words, '标'); const other = page({ reads: '标题已经改短了，要图吗？' }); await other.it.listen(); await other.say('两张'); assert.equal(other.did('here').length, 1);
});

test('much louder than its own voice was: perhaps a person, so the words stay on the page; but it does not answer itself when the loudspeaker is turned up', async () => {
  const learned = [], p = page({ reads: '标题已经改短了，都在第二页。' }); await p.it.listen(); p.ear.echoed = one => learned.push(one.above); await p.say('第二页', { above: 5, silent: true }); assert.deepEqual(p.did('here'), []); assert.equal(p.words, '第二页'); assert.ok(p.line.acts.some(act => act.label === 'talk.itWas')); assert.deepEqual(learned, [5]);
  const two = page({ reads: '标题已经改短了，都在第二页。' }); await two.it.listen(); await two.say('视频', { above: 5, silent: true }); assert.deepEqual(two.did('here'), [], 'two signs are too few to be sure of them'); assert.equal(two.words, '视频');
  await p.say('标题已经改短了', { above: 1.5 }); const q = page({ reads: '标题已经改短了，都在第二页。' }); await q.it.listen(); await q.say('第二页', { above: 1.5 }); assert.deepEqual(q.did('here'), []); assert.deepEqual(q.did('resume'), [[]]);
});

test('the recognizer is being started again: the edge says so', async () => {
  const p = page(); await p.it.listen(); p.events().slow(true); assert.equal(p.edge.state, 'starting'); p.events().slow(false); assert.equal(p.edge.state, 'open');
});

test('a stop takes back what was said before it and still waits for its turn, and nothing of that reads on', async () => {
  for (const second of ['再加一行', '都在第二页']) {
    let go; const p = page({ reads: '标题已经改短了，都在第二页。', aimed: () => new Promise(done => { go = done; }) }); await p.it.listen(); await p.say('把封面换成蓝色的'); await p.say(second); await p.say('停'); go({ to: 'here' }); await p.settle();
    assert.deepEqual(p.did('here'), [], second); assert.deepEqual(p.did('resume'), [], second); assert.equal(p.did('quiet').length, 1); if (second === '再加一行') assert.ok(p.did('box').some(row => row[0] === second), 'it stands in the box');
  }
});

test('what is written behind a stop out of its own voice is no sentence', async () => {
  const p = page({ reads: '合计是一百二十万元。' }); await p.it.listen(); await p.say('挺爱20万', { partial: '挺。' }); assert.equal(p.did('quiet').length, 1); assert.deepEqual(p.did('aim'), []); assert.equal(p.words, '挺爱20万'); const q = page({ reads: '合计是一百二十万元。' }); await q.it.listen(); await q.say('停，换成蓝色的'); assert.deepEqual(q.did('here'), [['换成蓝色的']]);
});

test('what stands behind a stop is not thrown away as an echo, and neither is a long answer', async () => {
  const p = page({ reads: '我可以把标题改短再给你看。' }); await p.it.listen(); await p.say('停，把标题改短'); assert.deepEqual(p.did('quiet'), [[]]); assert.equal(p.words, '把标题改短'); assert.ok(p.line.acts.some(act => act.label === 'talk.itWas'));
  const q = page({ reads: '要换新的，还是保留原来的标题？' }); await q.it.listen(); await q.say('保留原来的标题'); assert.equal(q.words, '保留原来的标题');
  const n = page({ reads: '第三季度的合计是一百二十万。' }); await n.it.listen(); await n.say('合计120万停'); assert.deepEqual(n.did('quiet'), [[]]); n.reading = '第三季度的合计是一百二十万。'; await n.say('合计120万停，改短标题'); assert.deepEqual(n.did('aim').at(-1)[0], '改短标题');
});

test('an answer is never learned as its own voice: the next stop is as loud as it', async () => {
  const learned = []; const p = page({ reads: '你要第一个还是第三个？' }); await p.it.listen(); p.ear.echoed = one => learned.push(one.id); await p.say('第三个', { alone: true }); assert.deepEqual(learned, []);
  const q = page({ reads: '标题已经改短了，都在第二页。' }); await q.it.listen(); q.ear.echoed = one => learned.push(one.id); await q.say('都在第二页'); assert.equal(learned.length, 1);
});

test('what is about to be read is nobody\'s echo before it sounds', async () => {
  const p = page({ reads: '标题改短点，换成蓝色，然后删掉第二行。' }); await p.it.listen(); p.it.voice('soon'); await p.say('换成蓝色'); assert.equal(p.did('here').length, 1);
  const q = page({ reads: '标题改短点，换成蓝色，然后删掉第二行。' }); await q.it.listen(); q.it.voice('soon'); q.it.voice(true); await q.say('换成蓝色'); assert.equal(q.did('here').length, 0);
  const r = page({ reads: '报告写好了。' }); await r.it.listen(); await r.it.hold(); r.it.release(); r.reading = '标题换成蓝色的。'; r.it.voice('soon'); await r.say('换成蓝色'); assert.equal(r.did('here').length, 1, 'a reading that was cut a moment ago does not change that');
});

test('how loud the person is, is learned from what was given to somebody, and from nothing else', async () => {
  const loud = []; const p = page(); await p.it.listen(); p.ear.spoke = one => loud.push(one.id); await p.say('把标题改短'); assert.equal(loud.length, 1); p.aimed = { to: 'nobody' }; await p.say('晚上吃什么'); await p.say(''); assert.equal(loud.length, 1);
  const asks = page({ waits: 'question' }); await asks.it.listen(); asks.ear.spoke = one => loud.push(one.id); await asks.say('如意，把合同发给客户'); assert.equal(asks.did('box').length, 1); assert.equal(loud.length, 1, 'what went into the box is not counted');
  const twice = page({ service: true }); await twice.it.listen(); twice.ear.spoke = one => loud.push('service'); await twice.say('标题改短'); twice.it.called({ name: 'add_request' }); await twice.settle(); assert.ok(loud.filter(one => one === 'service').length <= 1);
});

test('the microphone breaks down behind a stop: it still counts', async () => {
  const p = page({ reads: '标题已经改短了。' }); await p.it.listen(); const one = { id: 1, at: 1 }, on = p.events(); on.start(one); on.lost(new Error('x')); on.late(one, '停'); await p.settle(); assert.deepEqual(p.did('quiet'), [[]]);
  const behind = page({ reads: '标题已经改短了。' }); await behind.it.listen(); behind.front = false; const three = { id: 1, at: 1 }; behind.events().start(three); behind.events().lost(new Error('x')); behind.events().late(three, '停'); assert.deepEqual(behind.did('quiet'), [[]], 'also with another program in front');
  const like = page({ reads: '标题已经改短了。' }); await like.it.listen(); like.front = false; const four = { id: 1, at: 1 }; like.events().start(four); like.events().lost(new Error('x')); like.events().late(four, '平'); assert.deepEqual(like.did('quiet'), [[]], 'also when it only sounds like one');
  const q = page({ reads: '标题已经改短了。' }); await q.it.listen(); const two = { id: 1, at: 1 }; q.events().start(two); q.events().lost(new Error('x')); q.events().late(two, '两瓶'); assert.equal(q.kept, '两瓶');
});

test('heard when the reading was over, and perhaps its own voice: the words stay on the page', async () => {
  const p = page(); await p.it.listen(); p.rang = '好的，已经改好了。'; await p.say('好的，已经改好了', { late: 'perhaps', voiceEnd: 32000, silent: true }); assert.deepEqual([...p.did('aim'), ...p.did('here')], []); assert.equal(p.words, '');
  await p.say('把封面换成蓝色的', { late: 'perhaps' }); assert.deepEqual(p.did('aim'), []); assert.equal(p.words, '把封面换成蓝色的'); assert.ok(p.line.acts.some(act => act.label === 'talk.itWas'));
  const q = page({ reads: '好的，已经改好了。' }); await q.it.listen(); await q.say('好的，已经改好了', { late: 'sure', voiceEnd: 32000 }); assert.deepEqual(q.did('aim'), [], 'all of it was said before it was silenced'); await q.say('把封面换成蓝色的', { late: 'sure', voiceEnd: 32000 }); assert.equal(q.did('here').length, 1);
});

test('what only perhaps was the name opens nothing and goes to no service', async () => {
  const p = page({ service: true, config: { liveTalkUnnamed: 'skip' } }); await p.it.listen(); const one = { id: 1, at: 1 }, on = p.events(); on.start(one); on.sound(one, new Float32Array(50)); on.words(one, '如意叔叔', { settled: true }); on.end(one, '如意叔叔到了'); await p.settle(); assert.deepEqual(p.did('line begin'), []); assert.equal(p.did('aim').length, 1);
  const q = page({ aimed: { to: 'nobody' } }); await q.it.listen(); for (const text of ['晚上吃什么', '把窗户关一下', '明天几点开会']) await q.say(text); const aims = q.did('aim').length; await q.say('如意郎君在哪里', { partial: '如意。' }); await q.say('把灯打开'); assert.equal(q.did('aim').length, aims, 'it still keeps out of it');
});

test('nothing of its own voice comes back (headphones): a short answer is an answer, and words that it just read stay on the page', async () => {
  const p = page({ reads: '三张表合好了，一共一百二十行。' }); await p.it.listen(); await p.say('两个', { alone: true }); assert.deepEqual(p.did('here'), [['两个']]);
  const back = page({ reads: '三张表合好了，一共一百二十行。' }); await back.it.listen(); await back.say('一百二十行', { alone: true }); assert.deepEqual(back.did('here'), [], 'perhaps the headphones were put down'); assert.equal(back.words, '一百二十行'); assert.ok(back.line.acts.some(act => act.label === 'talk.itWas')); assert.deepEqual(back.did('resume'), [[]]);
  const q = page({ reads: '三张表合好了，一共一百二十行。' }); await q.it.listen(); await q.say('两个'); assert.deepEqual(q.did('here'), []);
});

test('its own voice does not stop it for long, and after two times not at all', async () => {
  const p = page({ reads: '三张表合好了，一共一百二十行。' }); await p.it.listen();
  await p.say('一共一百二十行'); assert.deepEqual(p.did('resume'), [[]]); assert.deepEqual(p.did('aim'), []);
  await p.say('三张表合好了'); assert.equal(p.did('hush').length, 2);
  await p.say('一共一百二十行', { partial: '一共一百' }); assert.equal(p.did('hush').length, 2, 'only words silence it now');
  await p.say('三张合好', { partial: '三张合好' }); assert.equal(p.did('hush').length, 2, 'written down wrong it still resembles what is read'); assert.deepEqual(p.did('aim'), []);
  await p.say('把南京写细一点', { partial: '把南京' }); assert.equal(p.did('hush').length, 3); assert.equal(p.did('here').length, 1);
  const knock = page({ reads: '第一句。' }); await knock.it.listen(); const one = { id: 1, at: 1 }; knock.events().start(one); knock.events().nothing(one); assert.deepEqual(knock.did('resume'), [[]], 'a knock on the table');
});

test('nothing is allowed by voice: a yes only shows the card, a plain no counts, everything else stays with the person', async () => {
  for (const [said, here, line, kept] of [['删吧', 0, 'talk.pressYes', ''], ['好的', 0, 'talk.pressYes', ''], ['不要', 1, null, ''], ['顺便把标题也改了', 0, 'talk.waitsForYes', '顺便把标题也改了']]) {
    const p = page({ waits: 'permission' }); await p.it.listen(); await p.say(said);
    assert.deepEqual(p.did('here'), []); assert.equal(p.did('other').length, here, said); assert.equal(p.did('no').length, here, 'it is marked as a no, so it counts the first time'); assert.equal(p.kept, kept, said); if (line) { assert.equal(p.line.text, line); assert.deepEqual(p.did('show'), [['a']]); } assert.equal(p.did('aim').length, line === 'talk.waitsForYes' ? 1 : 0, said);
  }
  const held = page({ waits: 'permission' }); await held.it.hold(); const one = { id: 1, at: 1 }; held.events().start(one); held.it.release(); held.events().end(one, '可以删'); await held.settle(); assert.deepEqual(held.did('here'), [], 'not by holding the key either');
  const far = page({ waits: 'permission', aimed: { to: 'thread', id: 'b', by: 'name' }, place: { kind: 'steward', id: '', title: '' } }); await far.it.listen(); await far.say('产品页翻译，可以删'); await far.pass(3100);
  assert.deepEqual(far.did('other'), [], 'nor one that is not in view'); assert.deepEqual(far.did('show'), [['b']]);
  const asks = page({ waits: 'question' }); await asks.it.listen(); await asks.say('用甲'); assert.deepEqual(asks.did('here'), [['用甲']], 'an answer to its question');
});

test('what could not be given to anybody is in the box again', async () => {
  const p = page({ fails: true }); await p.it.listen(); await p.say('把标题改短'); assert.equal(p.kept, '把标题改短'); assert.equal(p.line.text, 'refused');
  const q = page({ aimed: { to: 'unclear', by: 'thread' } }); await q.it.listen(); await q.say('把标题改短'); assert.equal(q.kept, '把标题改短'); assert.equal(q.line.text, 'talk.unclear');
  const r = page({ aimed: () => Promise.reject(new Error('offline')) }); await r.it.listen(); await r.say('把标题改短'); assert.equal(r.kept, '把标题改短'); assert.equal(r.line.text, 'offline'); await r.say('如意'); assert.equal(r.line.text, 'talk.yes', 'and it goes on');
});

test('"done" is said from the rows of the threads, once, and never into what the person is saying', async () => {
  const p = page(); await p.it.listen(); await p.say('把标题改短'); p.it.news(); assert.deepEqual(p.did('read'), [], 'the old end of the thread is not the new one');
  p.rows = [{ ...ROWS[0], mark: 'run', turn: 4 }, ROWS[1]]; p.it.news(); p.rows = [{ ...ROWS[0], turn: 4 }, ROWS[1]]; p.last = 'last-key'; p.it.news(); p.it.news(); assert.deepEqual(p.did('read'), [['last-key', 3]]);
  const q = page({ aimed: { to: 'thread', id: 'b', by: 'name' } }); await q.it.listen(); await q.say('产品页翻译，短一点'); await q.pass(3100); q.reading = ''; q.it.voice(false); await q.pass(1);
  q.rows = [ROWS[0], { ...ROWS[1], mark: 'fail', turn: 5, says: '' }]; q.it.news(); assert.equal(q.did('say').at(-1)[0], 'talk.failed:产品页翻译', 'it was running when the words came');
  const none = page({ config: { liveTalkAloud: 'none' } }); await none.it.listen(); await none.say('x改短'); none.rows = [{ ...ROWS[0], turn: 4 }]; none.it.news(); assert.deepEqual(none.did('read'), []);
});

test('whoever is picked on the edge gets every sentence until another thread is in view', async () => {
  const p = page(); await p.it.listen(); p.it.choose({ kind: 'thread', id: 'b', title: '产品页翻译' }); assert.equal(p.edge.to, '产品页翻译'); await p.say('短一点'); assert.deepEqual(p.did('other'), [['b', '短一点']]); assert.deepEqual(p.did('aim'), [['短一点', 'b', false]], 'that thread looks at it, not the one in view');
  p.place = { kind: 'thread', id: 'c', title: '第三条' }; p.it.moved(); assert.equal(p.edge.to, '第三条'); await p.say('这句给它'); assert.equal(p.did('other').length, 1);
});

test('the first press asks, later ones listen or stop listening; writing into the box is left alone', async () => {
  assert.equal(page({ config: { liveTalkWay: 'ask' } }).it.press(), null); assert.equal(page({ config: { liveTalkWay: 'box' } }).it.press(), false);
  const p = page(); assert.equal(p.it.press(), true); await p.settle(); assert.equal(p.it.on, true); assert.equal(p.it.press(), true); assert.equal(p.it.on, false); assert.deepEqual(p.did('keep'), [[true], [false]]); assert.equal(p.edge, null);
});

const wired = p => p.log.filter(row => row[0].startsWith('line ')).map(row => row.join(' ').slice(5)).join(', ');

test('a service that answers at once: it hears what is said to Ruyi, answers itself, and nothing enters a thread', async () => {
  const p = page({ service: true }); await p.it.listen(); assert.equal(p.edge.service, '千问', 'the edge says so all the time'); await p.say('今天天气不错'); assert.equal(wired(p), 'begin, feed 100, finish'); assert.deepEqual(p.did('aim'), []);
  p.it.said('是啊', false); assert.equal(p.line.text, 'talk.says:如意'); p.it.said('是啊，出去走走？', true); await p.pass(7000); assert.deepEqual([...p.did('here'), ...p.did('aim'), ...p.did('steward')], [], 'an answer came, so nobody else gets the sentence');
  p.front = false; p.log.length = 0; await p.say('旁边的人在说话', { partial: '旁边的人' }); assert.equal(wired(p), '', 'without the name no sound leaves this computer'); await p.say('如意，几点了', { partial: '如意，几' }); assert.equal(wired(p), 'begin, feed 100, finish', 'with it, also the sound from before the name was understood');
});

test('what it asks for is done with the words of the person, and never before the sentence has ended', async () => {
  const p = page({ service: true }); await p.it.listen(); const one = { id: 1, at: 1 }, on = p.events(); on.start(one); on.sound(one, new Float32Array(50)); assert.equal(wired(p), '', 'nothing goes out before its words are known here'); on.words(one, '把标题改短', { settled: true }); on.pause(one); p.it.called({ id: 'c1', name: 'add_request', what: '改标题' }); await p.settle(); assert.deepEqual(p.did('aim'), [], 'half a second of silence is not the end');
  on.back(one); assert.equal(wired(p), 'begin, feed 50, finish, cancel, begin true'); on.pause(one); p.it.called({ id: 'c2', name: 'add_request', what: '改标题加粗' }); on.end(one, '把标题改短，再加粗'); await p.settle();
  assert.deepEqual(p.did('aim'), [['把标题改短，再加粗', 'a', true]]); assert.deepEqual(p.did('here'), [['把标题改短，再加粗']]); assert.deepEqual(p.did('line answer'), [['c2', 'given']], 'the first call died with the answer it belonged to');
  p.it.called({ id: 'c3', name: 'start_work', what: 'x' }); await p.settle(); assert.deepEqual(p.did('line answer').at(-1), ['c3', 'given']); assert.equal(p.did('here').length, 1, 'one sentence is handed on once');
  const other = page({ service: true, aimed: { to: 'thread', id: 'b', by: 'name' } }); await other.it.listen(); await other.say('产品页翻译，短一点'); other.it.called({ id: 'c', name: 'add_request' }); await other.settle(); assert.deepEqual(other.did('line answer'), [['c', 'named']]); assert.deepEqual(other.did('other'), []); await other.pass(3100); assert.equal(other.did('other').length, 1);
  const fresh = page({ service: true }); await fresh.it.listen(); await fresh.say('订一张票'); fresh.it.called({ id: 'c', name: 'start_work' }); await fresh.settle(); assert.deepEqual(fresh.did('line answer'), [['c', 'named']]); await fresh.press('talk.no'); await fresh.pass(5000); assert.deepEqual(fresh.did('steward'), []); assert.equal(fresh.kept, '订一张票');
});

test('it cannot say yes, "stop" does not go through it, and an echo is taken back', async () => {
  const p = page({ service: true, waits: 'permission' }); await p.it.listen(); await p.say('可以，删吧'); assert.deepEqual(p.did('here'), []); assert.equal(p.line.text, 'talk.pressYes'); assert.equal(wired(p), '', 'an open card is dealt with here');
  p.it.called({ id: 'c', name: 'ask_confirm' }); await p.settle(); assert.deepEqual(p.did('here'), []);
  const q = page({ service: true, letGo: true }); await q.it.listen(); await q.say('停', { partial: '停' }); assert.equal(wired(q), 'cancel', 'its sound has not left this computer'); assert.deepEqual(q.did('quiet'), [[]]);
  q.it.called({ id: 'late', name: 'start_work' }); await q.pass(5000); assert.deepEqual(q.did('steward'), [], 'what comes after "stop" is not done');
  const r = page({ service: true, reads: '三张表合好了，一共一百二十行。' }); await r.it.listen(); await r.say('一共一百二十行'); assert.equal(wired(r), ''); assert.deepEqual(r.did('resume'), [[]]);
});

test('no answer from there: the sentence goes the usual way, and the next ones do for a minute', async () => {
  for (const how of ['late', 'gone']) {
    const p = page({ service: true }); await p.it.listen(); await p.say('把标题改短'); assert.deepEqual(p.did('here'), []); if (how === 'late') await p.pass(6100); else { p.it.lineFails('closed 1006'); await p.settle(); }
    assert.deepEqual(p.did('here'), [['把标题改短']], how); assert.equal(p.edge.service, ''); p.log.length = 0; await p.say('再加粗'); assert.equal(wired(p), ''); assert.equal(p.did('here').length, 1); await p.pass(61000); p.it.touched(); await p.say('加一行'); assert.ok(wired(p).startsWith('begin'));
  }
});

/* what an independent review found (2026-12-31) */

test('let go: the microphone is closed at once, what is said after that is nobody\'s; the sentence still arrives', async () => {
  const p = page({ local: false, cloud: true }); await p.it.hold(); const one = { id: 1, at: 1 }; p.events().start(one); p.it.release(); assert.deepEqual(p.did('mute'), [[]], 'closed before the words are there'); assert.deepEqual(p.did('shut'), []);
  await p.settle(); assert.deepEqual(p.did('shut'), [], 'the sentence still waits for its words'); p.events().end(one, '把标题改短'); await p.settle(); assert.deepEqual(p.did('here'), [['把标题改短']]); assert.deepEqual(p.did('shut'), [[]]);
  const again = page(); await again.it.hold(); const first = { id: 1, at: 1 }; again.events().start(first); again.it.release(); await again.it.hold(); assert.equal(again.did('open mic').length, 2); assert.equal(again.did('ear').length, 1, 'the first sentence is not forgotten');
  again.events().end(first, '第一句'); await again.settle(); assert.deepEqual(again.did('here'), [['第一句']]); assert.deepEqual(again.did('shut'), [], 'it is held again');
});

test('taken into the hand while something else was heard: surely for Ruyi, and other windows hear nothing', async () => {
  const p = page(); p.front = false; await p.it.listen(); const one = { id: 1, at: 1 }; p.events().start(one); await p.it.hold(); p.events().held(one); p.it.release(); p.events().end(one, '加一行合计'); await p.settle(); assert.deepEqual(p.did('here'), [['加一行合计']]); assert.deepEqual(p.did('others'), [[true], [false]]);
  const other = page(); await other.it.listen(); const heard = { id: 1, at: 1 }; other.events().start(heard); other.it.deafen(true); other.events().words(heard, '加一行', { settled: true }); other.events().end(heard, '加一行合计'); await other.settle(); await other.say('再加粗'); other.it.deafen(false); await other.settle();
  assert.deepEqual([...other.did('aim'), ...other.did('here')], []); await other.say('这句是这里的'); assert.equal(other.did('here').length, 1);
});

test('what did not arrive stands in the box: refused, or lost after it was taken', async () => {
  const p = page({ fails: true }); await p.it.listen(); await p.say('把标题改短'); assert.equal(p.kept, '把标题改短'); assert.equal(p.line.text, 'refused');
  const s = page({ place: { kind: 'steward', id: '', title: '' }, aimed: { to: 'steward' } }); s.steward = () => false; await s.it.listen(); await s.say('都怎么样了'); assert.equal(s.kept, '都怎么样了', 'his line is full'); assert.equal(s.line.text, 'talk.stewardBusy');
  const far = page({ aimed: { to: 'steward' } }); far.steward = () => null; await far.it.listen(); await far.say('都怎么样了'); assert.equal(far.line.text, 'talk.stewardFailed', 'nobody says that he has it');
  const wrong = page({ aimed: () => { throw new Error('no answer'); } }); await wrong.it.listen(); await wrong.say('把标题改短'); assert.equal(wrong.kept, '把标题改短'); await wrong.say('再说一句'); assert.equal(wrong.did('aim').length, 2, 'the next one is dealt with');
});

test('the empty page is left before the words are there: the thread that was opened does not get them', async () => {
  const p = page({ place: { kind: 'new', id: '', title: '' }, aimed: { to: 'new' } }); await p.it.listen(); const one = { id: 1, at: 1 }; p.events().start(one); p.place = { kind: 'thread', id: 'a', title: '三张表' }; p.events().end(one, '如意，做一份周报'); await p.settle();
  assert.deepEqual(p.did('here'), []); assert.equal(p.line.text, 'talk.willNew:talk.newTask'); await p.pass(3100); assert.deepEqual(p.did('steward'), [['做一份周报', { missionId: '' }]]);
  const stays = page({ place: { kind: 'new', id: '', title: '' }, aimed: { to: 'nobody' } }); await stays.it.listen(); await stays.say('晚上吃什么'); assert.deepEqual(stays.did('here'), [], 'an unnamed sentence is looked at on the empty page, too'); assert.equal(stays.did('aim').length, 1);
  const goes = page({ place: { kind: 'new', id: '', title: '' }, aimed: { to: 'new' } }); await goes.it.listen(); await goes.say('做一份周报'); assert.deepEqual(goes.did('here'), [['做一份周报']]);
});

test('two sentences for a thread that is not in view: both arrive, each after its own three seconds', async () => {
  const p = page({ aimed: { to: 'thread', id: 'b', by: 'name' } }); await p.it.listen(); await p.say('产品页翻译，短一点'); await p.pass(1500); await p.say('产品页翻译，再加粗');
  await p.pass(1600); assert.deepEqual(p.did('other'), [['b', '产品页翻译，短一点']]); assert.equal(p.line.text, 'talk.will:产品页翻译', 'the line of the second is still there'); await p.pass(1500); assert.equal(p.did('other').length, 2);
  const q = page({ aimed: { to: 'thread', id: 'b', by: 'name' } }); await q.it.listen(); await q.say('产品页翻译，短一点'); await q.say('产品页翻译，再加粗'); await q.say('不对'); await q.pass(5000); assert.deepEqual(q.did('other'), []); assert.deepEqual(q.did('box').map(row => row[0]), ['产品页翻译，短一点', '产品页翻译，再加粗'], 'taken back by voice: the words stay, like with the button');
  const w = page({ aimed: { to: 'ask', ids: ['a', 'b'], by: 'steward' } }); await w.it.listen(); await w.say('标题再短点'); w.aimed = { to: 'here' }; await w.say('产品页那边呢'); w.aimed = { to: 'ask', ids: ['a', 'b'] }; await w.say('表头呢'); assert.deepEqual(w.did('box'), [['标题再短点']], 'a question whose line is gone gives its words back');
});

test('with a service: the next sentence before an answer, and each one is handed on once, with its own words', async () => {
  const p = page({ service: true }); await p.it.listen(); await p.say('把标题改短'); await p.say('产品页也看看', { partial: '产品页' });
  assert.deepEqual(p.did('here'), [['把标题改短']], 'nothing came for the first one: it goes the usual way'); assert.ok(wired(p).includes('finish, cancel, begin'));
  p.it.called({ id: 'c', name: 'add_request' }); await p.settle(); assert.deepEqual(p.did('here').at(-1), ['产品页也看看']); await p.pass(7000); assert.equal(p.did('here').length, 2); assert.equal(p.edge.service, '千问', 'the time of a sentence that is over does not end the service');
  const q = page({ service: true }); await q.it.listen(); await q.say('把标题改短'); await q.say('停', { partial: '停' }); await q.pass(7000); assert.deepEqual(q.did('here'), []); assert.equal(q.edge.service, '千问'); assert.equal(q.kept, '把标题改短');
  const e = page({ service: true }); await e.it.listen(); await e.say('把标题改短'); e.it.said('', true); await e.settle(); assert.deepEqual(e.did('here'), [['把标题改短']], 'it has said nothing and asked for nothing');
  const f = page({ service: true }); await f.it.listen(); await f.say('把标题改短'); f.it.said('好，改好了', false); f.it.unfounded('done'); await f.settle(); assert.equal(f.line.text, 'talk.byRecord'); assert.deepEqual(f.did('here'), [['把标题改短']], 'it said "done" and did nothing: the sentence is not lost');
});

test('the service is taken off in Settings: the line is shut at once, without a word of trouble', async () => {
  const p = page({ service: true }); await p.it.listen(); await p.say('把标题改短'); p.service = false; await p.it.follow(); assert.ok(wired(p).endsWith('shut')); assert.equal(p.edge.service, ''); await p.settle(); assert.deepEqual(p.did('here'), [['把标题改短']]); assert.notEqual(p.line?.text, 'talk.lineLost');
});

test('"wait", a breath, and then what is wanted: the rest is a sentence', async () => {
  const p = page(); await p.it.listen(); await p.say('等一下，把标题改短', { partial: '等一下' }); assert.deepEqual(p.did('quiet'), [[]]); assert.deepEqual(p.did('here'), [['把标题改短']]);
  const q = page(); await q.it.listen(); await q.say('停，别念了。'); assert.deepEqual(q.did('here'), []); await q.say('停车场的那张表加一列'); assert.deepEqual(q.did('here'), [['停车场的那张表加一列']]);
});

test('what the record says: waits for review, stopped, done are three things', async () => {
  for (const [mark, text] of [['review', 'talk.review'], ['stopped', 'talk.stopped'], ['done', 'talk.done']]) {
    const p = page({ aimed: { to: 'thread', id: 'b', by: 'name' } }); await p.it.listen(); await p.say('产品页翻译，短一点'); await p.pass(3100); p.rows = [{ ...ROWS[1], mark, says: '日文版还差一段。', turn: 6 }]; p.reading = ''; p.it.news(); assert.ok(p.did('say').at(-1)[0].startsWith(text + ':产品页翻译'), mark);
  }
});

test('an open question: a sentence without the name is looked at first; about something dangerous no voice answers, not even with a no', async () => {
  const p = page({ waits: 'question', aimed: { to: 'nobody' } }); await p.it.listen(); await p.say('第二个吧'); assert.deepEqual(p.did('here'), []); await p.say('如意，第二个'); assert.deepEqual(p.did('here'), [['第二个']]);
  const h = page({ waits: 'hard' }); await h.it.listen(); for (const words of ['不要', '可以', '如意，不要']) await h.say(words); assert.deepEqual([...h.did('here'), ...h.did('other')], []); assert.equal(h.line.text, 'talk.pressYes'); assert.deepEqual(h.did('show').at(-1), ['a']);
});

test('too long for one piece: the rest belongs to the same sentence', async () => {
  const p = page(); p.front = false; await p.it.listen(); const one = await p.say('如意，先说第一段'); await p.pass(20000); p.front = false; const rest = await p.say('后面还有第二段', { goesOn: one });
  assert.deepEqual(p.did('aim').map(row => [row[0], row[2]]), [['先说第一段', true], ['后面还有第二段', true]]); assert.equal(rest.goesOn, null);
});

test('its own voice, or somebody who uses the same words', async () => {
  const p = page({ reads: '要把标题改短吗？' }); await p.it.listen(); await p.say('把标题改短', { voiceEnd: 9000 }); assert.deepEqual(p.did('here'), []); assert.deepEqual(p.did('resume'), [[]]);
  const q = page({ reads: '要把标题改短吗？' }); await q.it.listen(); await q.say('把标题改短', { voiceEnd: 26000 }); assert.deepEqual(q.did('here'), [['把标题改短']], 'it was silent after a moment, and somebody went on');
  const r = page(); await r.it.listen(); const one = { id: 9, at: 1 }; r.events().start(one); r.reading = '三张表合好了，一共一百二十行。'; r.events().words(one, '一共', { settled: false }); r.reading = ''; r.events().end(one, '一共一百二十行'); await r.settle(); assert.deepEqual(r.did('here'), [], 'also what it began to say later');
});

test('pressed again: what was just being said stands in the box, what had ended still goes', async () => {
  const p = page(); await p.it.listen(); const ended = { id: 1, at: 1 }, open = { id: 2, at: 2 }; p.events().start(ended); p.events().end(ended, '把标题改短'); p.events().start(open); p.events().words(open, '再加', { settled: false }); assert.equal(p.it.press(), true); assert.deepEqual(p.did('mute'), [[]]); p.events().end(open, '再加一行'); await p.settle();
  assert.deepEqual(p.did('here'), [['把标题改短']]); assert.deepEqual(p.did('box'), [['再加一行']]); assert.deepEqual(p.did('shut'), [[]]); assert.equal(p.edge, null);
});

/* what the second look at the fixes found */

test('an answer by voice to an open question: neither a yes nor anything that cannot be taken back', async () => {
  for (const words of ['如意，都删掉吧', '如意，可以', '如意，好的', '如意，发给他']) { const p = page({ waits: 'question' }); await p.it.listen(); await p.say(words); assert.deepEqual([...p.did('here'), ...p.did('other')], [], words); assert.equal(p.line.text, 'talk.pressYes'); assert.deepEqual(p.did('show'), [['a']]); }
});

test('with a service that only talks: the words can be handed on with one press; cut off after "all right", they are handed on', async () => {
  const p = page({ service: true }); await p.it.listen(); await p.say('把标题改短'); p.it.said('标题是哪一份的？', true); assert.deepEqual(p.line.acts.map(act => act.label), ['talk.handOn']); await p.press('talk.handOn'); assert.deepEqual(p.did('here'), [['把标题改短']]);
  const q = page({ service: true }); await q.it.listen(); await q.say('把标题改短'); q.it.said('好的，', false); await q.say('再加粗', { partial: '再' }); assert.deepEqual(q.did('here'), [['把标题改短']]); q.it.called({ id: 'b', name: 'add_request' }); await q.settle(); assert.deepEqual(q.did('here').at(-1), ['再加粗']);
  const r = page({ service: true }); await r.it.listen(); await r.say('把标题改短'); r.it.said('好的，', false); const next = { id: 9, at: 9 }; r.events().start(next); r.events().words(next, '再', { settled: false }); r.it.called({ id: 'a', name: 'add_request' }); await r.settle(); assert.deepEqual(r.did('here'), [['把标题改短']], 'its tool comes while the next one is being spoken');
  const c = page({ service: true }); await c.it.listen(); await c.say('今天天气怎么样'); c.it.said('多云，下午可能有小雨，记得带伞', false); await c.say('再加粗', { partial: '再' }); assert.deepEqual(c.did('here'), [], 'a talk that was interrupted is no work');
  const short = page({ service: true }); await short.it.listen(); await short.say('几点了'); short.it.said('四点。', false); await short.say('谢谢', { partial: '谢' }); assert.deepEqual(short.did('here'), [], 'a short answer is an answer');
  const ends = page({ service: true }); await ends.it.listen(); await ends.say('几点了'); ends.it.said('四', false); const two = { id: 9, at: 9 }; ends.events().start(two); ends.events().words(two, '谢', { settled: false }); ends.it.said('四点。', true); ends.events().end(two, '谢谢'); await ends.settle(); assert.ok(!ends.did('here').some(([words]) => words === '几点了'), 'its end comes while the next one is being spoken');
  for (const promise of ['好的，我马上', '好的，这就', '嗯，好的', '好嘞', '好的好的', '没问题，马上', "OK, I'll", 'Sure, let', '好的，我马上让他改']) { const p_ = page({ service: true }); await p_.it.listen(); await p_.say('把标题改短'); p_.it.said(promise, false); await p_.say('还有一件事', { partial: '还' }); assert.deepEqual(p_.did('here')[0], ['把标题改短'], promise); }
  for (const why of ['done', 'handed']) { const cut = page({ service: true }); await cut.it.listen(); await cut.say('把标题改短'); cut.it.said('好的，标题已经', false); const next_ = { id: 9, at: 9 }; cut.events().start(next_); cut.events().words(next_, '还', { settled: false }); cut.it.unfounded(why); await cut.settle(); assert.deepEqual(cut.did('here'), [['把标题改短']], why + ', while the next one is being spoken'); }
  const fine = page({ service: true }); await fine.it.listen(); await fine.say('把标题改短'); fine.it.said('好的', false); const third = { id: 9, at: 9 }; fine.events().start(third); fine.events().words(third, '还', { settled: false }); fine.it.said('好的。', true); fine.events().end(third, '还有一件事'); await fine.settle(); fine.it.said('嗯', true); await fine.settle(); assert.deepEqual(fine.did('here')[0], ['把标题改短'], 'only "all right", and its end comes while the next one is being spoken');
  const mouse = page({ service: true }); await mouse.it.listen(); await mouse.say('先别动我的鼠标'); mouse.it.called({ id: 'c', name: 'stop' }); await mouse.settle(); await mouse.say('谢谢', { partial: '谢' }); assert.deepEqual(mouse.did('here'), [], 'its tool has done it');
});

test('after it has read the record, a wrong "done" is cut off and the question does not become work; one press makes it that', async () => {
  const p = page({ service: true }); await p.it.listen(); await p.say('做得怎么样了'); p.it.said('合同', false); p.it.unfounded('done', true); await p.settle(); assert.deepEqual(p.did('here'), []); assert.equal(p.line.text, 'talk.byRecord');
  await p.say('谢谢', { partial: '谢' }); assert.deepEqual(p.did('here'), [], 'nor with the next sentence');
  const q = page({ service: true }); await q.it.listen(); await q.say('做得怎么样了'); q.it.unfounded('done', true); await q.settle(); await q.press('talk.handOn'); assert.deepEqual(q.did('here'), [['做得怎么样了']]);
});

test('one line for several things: the named sentence keeps its buttons, the other one is asked about afterwards', async () => {
  const p = page({ aimed: { to: 'thread', id: 'b', by: 'name' } }); await p.it.listen(); await p.say('等一下，产品页翻译短一点'); assert.equal(p.line.text, 'talk.will:产品页翻译', 'not covered by what became of the stop');
  p.aimed = { to: 'nobody', by: 'steward' }; await p.say('晚上吃什么'); assert.equal(p.line.text, 'talk.will:产品页翻译'); await p.pass(3100); assert.equal(p.did('other').length, 1); assert.equal(p.line.text, 'talk.notMine:如意');
  const q = page({ aimed: { to: 'thread', id: 'b', by: 'name' } }); await q.it.listen(); await q.say('产品页翻译，短一点'); q.it.leave({ remember: false, atOnce: true }); await q.pass(5000); assert.deepEqual(q.did('other'), []); assert.equal(q.kept, '产品页翻译，短一点', 'switched off: nothing goes out any more');
});

test('a talk that began with Ruyi in front ends with it; one that began with the name goes on for a minute', async () => {
  const p = page(); await p.it.listen(); await p.say('把标题改短'); p.front = false; await p.say('旁边的人在说话'); assert.equal(p.did('aim').length, 1); assert.equal(p.did('here').length, 1); await p.say('如意，再加粗'); await p.pass(20000); await p.say('再加一行'); assert.equal(p.did('here').length, 3);
  const left = page(); await left.it.listen(); await left.it.hold(); const held = { id: 1, at: 1 }; left.events().start(held); left.events().held(held); left.it.release(); left.events().end(held, '按住说的'); await left.settle(); left.front = false; left.it.paint(); assert.equal(left.edge.state, 'name', 'held here'); left.front = true; await left.say('如意，加一行'); assert.equal(left.did('here').length, 2); left.front = false; await left.pass(16000); left.it.paint(); assert.equal(left.edge.state, 'name', 'held or named here, and then another program came in front'); await left.say('旁边的人在说话'); assert.equal(left.did('here').length, 2);
  await p.pass(61000); await p.say('不是跟它说的'); assert.equal(p.did('here').length, 3);
});

test('the list is some seconds behind: the end of the last turn is not told as the end of this one', async () => {
  const p = page({ place: { kind: 'thread', id: 'a', title: '三张表', turn: 4, runs: false } }); await p.it.listen(); await p.say('把标题改短'); p.rows = [{ ...ROWS[0], turn: 4, mark: 'done' }]; p.it.news(); assert.deepEqual(p.did('read'), [], 'turn 4 was there before'); p.rows = [{ ...ROWS[0], turn: 5, mark: 'done' }]; p.it.news(); await p.pass(1000); assert.deepEqual(p.did('read'), [], 'the list knows it before the page has written the answer'); p.last = 'last-key'; await p.pass(300); assert.deepEqual(p.did('read'), [['last-key', 3]]);
  const never = page({ place: { kind: 'thread', id: 'a', title: '三张表', turn: 4, runs: false } }); await never.it.listen(); await never.say('把标题改短'); never.rows = [{ ...ROWS[0], turn: 5, mark: 'done', says: '改短了。' }]; never.it.news(); for (let i = 0; i < 42; i += 1) await never.pass(300); assert.deepEqual([never.did('read').length, never.did('say').length], [0, 1], 'it is never written: what the list says is read');
});

/* what the fifth look found */

const withService = async said => { const p = page({ service: true }); await p.it.listen(); await p.say('把标题改短'); p.it.said(said, false); return p; };
const has = (p, name, words = '把标题改短') => p.did(name).some(([one]) => one === words);
test('audio keeps the reply alive, and a finished reply leaves no deadline behind', async () => {
  const p = await withService('标题');
  await p.pass(15000); p.it.progress(); await p.pass(15000);
  p.it.said('标题是哪一份的？', true); await p.pass(30000);
  assert.equal(p.edge.service, '千问');
  assert.deepEqual([...p.did('here'), ...p.did('box')], []);
  await p.press('talk.handOn'); assert.deepEqual(p.did('here'), [['把标题改短']]);
});

test('a partial reply goes silent: recover once, and never repeat a handover', async () => {
  for (const [reply, outcome] of [['好的，', 'here'], ['标题可以', 'box']]) {
    const p = await withService('好'); await p.pass(15000); p.it.said(reply, false); await p.pass(15000);
    assert.deepEqual([...p.did('here'), ...p.did('box')], []);
    await p.pass(6000); assert.deepEqual(p.did(outcome), [['把标题改短']]);
    if (outcome === 'box') assert.ok(p.line.text.includes(reply));
    p.it.lineFails('closed'); p.it.called({ id: 'late', name: 'add_request' }); await p.pass(60000);
    assert.deepEqual([...p.did('here'), ...p.did('box')], [['把标题改短']]);
  }
  const p = await withService('好的'); p.it.called({ id: 'work', name: 'add_request' }); await p.settle();
  p.it.lineFails('failed'); await p.pass(60000);
  assert.deepEqual([p.did('here'), p.did('box')], [[['把标题改短']], []]);
});

test('the answer is cut short, by the next sentence, a lost line, "stop" or switching off: the sentence is handed on or stands in the box, never neither', async () => {
  const only = ['好的，稍等', '稍等', '好的，我先让他看看', '好的，让它改', '行，交给我', '当然可以', 'On it', 'No problem', "Got it, I'm", "OK, I'll"], more = ['好的，标题', '今天天气', 'Well, the title', '我给你讲一个，从前有座山，山里有座庙', '我来自上海', '安排在下午三点', 'Let me see, it is four o\'clock'];
  for (const said of [...only, ...more]) { const p = await withService(said); await p.say('还有一件事', { partial: '还' }); assert.ok(has(p, 'here') || has(p, 'box'), said); assert.ok(!(has(p, 'here') && has(p, 'box')), said); assert.ok(has(p, more.includes(said) ? 'box' : 'here'), (more.includes(said) ? 'it had begun to say something: ' : 'no more than yes: ') + said); }
  for (const said of ['好的，', '今天天气']) {
    const lost = await withService(said); lost.it.lineFails('closed 1006'); await lost.settle(); assert.ok(has(lost, said === '好的，' ? 'here' : 'box'), 'line lost: ' + said);
    const later = await withService(said); const next = { id: 9, at: 9 }; later.events().start(next); later.events().words(next, '还', { settled: false }); later.it.lineFails('closed 1006'); await later.settle(); assert.ok(has(later, said === '好的，' ? 'here' : 'box'), 'line lost while the next one is being spoken: ' + said);
    const stopped = await withService(said); await stopped.say('停', { partial: '停' }); assert.ok(has(stopped, 'box') && !has(stopped, 'here'), 'stop: ' + said);
    const left = await withService(said); left.it.leave(); await left.settle(); assert.ok(has(left, said === '好的，' ? 'here' : 'box'), 'switched off: ' + said);
  }
  const ended = page({ service: true }); await ended.it.listen(); await ended.say('几点了'); ended.it.said('四点。', true); ended.it.lineFails('closed 1006'); ended.it.leave(); await ended.say('停', { partial: '停' }); assert.deepEqual([...ended.did('here'), ...ended.did('box')], [], 'its answer had come to an end');
});

test('"all right" came quickly and the person went on: the whole sentence is no more lost than any other', async () => {
  for (const end of ['late', 'lost', 'stop', 'off', 'next']) {
    const p = page({ service: true }); await p.it.listen(); const one = { id: 1, at: 1 }; p.events().start(one); p.events().words(one, '把标题改短', { settled: false }); p.events().pause(one); p.it.said('好的。', true); p.events().back(one); p.events().pause(one); p.events().end(one, '把标题改短，再加粗'); await p.settle();
    assert.ok(!p.line?.acts?.length, 'the old answer is not shown for the new words');
    if (end === 'late') await p.pass(6100); if (end === 'lost') p.it.lineFails('closed 1006'); if (end === 'stop') await p.say('停', { partial: '停' }); if (end === 'off') p.it.leave(); if (end === 'next') await p.say('还有一件事', { partial: '还' }); await p.settle();
    assert.ok(has(p, end === 'stop' ? 'box' : 'here', '把标题改短，再加粗'), end);
  }
});

test('off, no clock runs; on, the edge is drawn again every five seconds', async () => {
  const p = page(); p.it.paint(); assert.equal(p.clocks, 0); await p.it.listen(); assert.equal(p.clocks, 1); await p.pass(61000); assert.equal(p.edge.minutes, 1); await p.pass(60000); assert.equal(p.edge.minutes, 2); p.it.leave(); assert.equal(p.edge, null); await p.pass(5000); assert.equal(p.clocks, 0);
  const held = page(); await held.it.hold(); held.it.leave({ remember: false, atOnce: true }); assert.equal(held.edge, null); assert.deepEqual([held.did('shut').length, held.clocks, held.did('others').at(-1)], [1, 0, [false]], 'switched off while the microphone is in the hand');
  let yes; const slow = page({ opens: () => new Promise(done => { yes = done; }) }); const begun = slow.it.listen(); await slow.settle(); assert.equal(slow.edge.state, 'starting'); slow.it.leave({ remember: false, atOnce: true }); assert.deepEqual([slow.edge, slow.clocks], [null, 0], 'switched off before the browser had given the microphone'); yes(); await begun; assert.equal(slow.edge, null); assert.ok(slow.did('shut').length);
});

test('switched off: nothing is handed on any more, and everything that nobody has yet stands in the box, once', async () => {
  const off = p => p.it.leave({ remember: false, atOnce: true }), only = async (p, words, what) => { await p.settle(); await p.pass(30000); assert.deepEqual([...p.did('here'), ...p.did('other'), ...p.did('steward')], [], what); assert.deepEqual(p.did('box'), [[words]], what); };
  for (const said of ['', '好', '好的。', '今天']) { const p = page({ service: true }); await p.it.listen(); await p.say('把标题改短'); if (said) p.it.said(said, false); off(p); await only(p, '把标题改短', 'the service had said: ' + said); }
  const queued = await withService('好'); queued.it.lineFails('closed 1006'); off(queued); await only(queued, '把标题改短', 'it was just about to go the usual way');
  let give; const asked = page({ aimed: () => new Promise(done => { give = done; }) }); await asked.it.listen(); void asked.say('把标题改短'); await asked.settle(); off(asked); give({ to: 'here' }); await only(asked, '把标题改短', 'it was being asked whom that is for');
  const gives = []; const both = page({ service: true, aimed: () => new Promise(done => gives.push(done)) }); await both.it.listen(); for (const [i, words] of ['把标题改短', '再加粗'].entries()) { await both.say(words); both.it.called({ id: 'c' + i, name: 'add_request' }); await both.settle(); } assert.equal(gives.length, 2); off(both); for (const done of gives) done({ to: 'here' }); await both.settle(); assert.deepEqual([both.did('here'), both.did('box')], [[], [['把标题改短'], ['再加粗']]], 'two at once');
  const rest_ = page(); await rest_.it.listen(); const four = { id: 1, at: 1 }; rest_.events().start(four); rest_.events().words(four, '停', { settled: false }); rest_.events().words(four, '停', { settled: true }); rest_.events().words(four, '停，把标题改短', { settled: false }); off(rest_); await only(rest_, '把标题改短', 'what came after a stop');
  const halt = page(); await halt.it.listen(); const five = { id: 1, at: 1 }; halt.events().start(five); halt.events().words(five, '停', { settled: false }); halt.events().words(five, '停', { settled: true }); off(halt); await halt.settle(); assert.deepEqual(halt.did('box'), [], 'a stop is no text');
  const spoken = page(); await spoken.it.hold(); const one = { id: 1, at: 1 }; spoken.events().start(one); spoken.events().words(one, '把标题改短', { settled: false }); off(spoken); spoken.it.release(); await only(spoken, '把标题改短', 'held, and its words were known so far');
  for (const [known, came, box] of [['', '把标题改短', [['把标题改短']]], ['把标题', '把标题改短', [['把标题'], ['把标题改短', '把标题']]], ['把标题改短', '把标题', [['把标题改短']]], ['', '停', []]]) { const p = page(); await p.it.hold(); const late = { id: 1, at: 1 }; p.events().start(late); if (known) p.events().words(late, known, { settled: false }); p.it.release(); off(p); p.events().late(late, came); await p.settle(); assert.deepEqual([p.did('box'), p.did('here')], [box, []], 'the words came back after that: ' + came); }
  const ended = page(); await ended.it.listen(); const two = { id: 1, at: 1 }; ended.events().start(two); ended.events().words(two, '把标题', { settled: false }); ended.events().end(two, '把标题改短'); off(ended); await only(ended, '把标题改短', 'its words had just come');
  const strange = page({ config: { liveTalkUnnamed: 'skip' } }); await strange.it.listen(); const three = { id: 1, at: 1 }; strange.events().start(three); strange.events().words(three, '晚上吃什么', { settled: false }); off(strange); strange.events().late(three, '晚上吃什么'); await strange.settle(); assert.deepEqual(strange.did('box'), [], 'what was said to somebody else is not written down');
});

test('the switch in Settings: all of it ends, also a sentence that only waits for its words', async () => {
  const p = page({ config: { liveTalkWay: 'box' } }); assert.equal(p.it.allow(false), false, 'it was never on'); assert.deepEqual(p.did('shut'), []); p.it.allow(true); await p.it.hold(); const one = { id: 1, at: 1 }; p.events().start(one); p.events().end(one, '把标题改短'); p.it.release(); assert.equal(p.it.allow(false), true); await p.settle(); await p.pass(30000); assert.deepEqual([p.did('here'), p.did('box'), p.edge], [[], [['把标题改短']], null]); assert.equal(p.it.allow(false), false);
});

test('taken into the hand, let go before the microphone was there, and taken again: the second time counts', async () => {
  for (const order of [[0, 1], [1, 0]]) {
    const opens = []; const p = page({ opens: () => new Promise(done => opens.push(done)) }); const first = p.it.hold(); await p.settle(); p.it.release(); const second = p.it.hold(); await p.settle(); for (const i of order) { opens[i](); await p.settle(); } await first; await second;
    assert.equal(p.it.holding, true, order.join()); assert.equal(p.edge.state, 'held'); const one = { id: 1, at: 1 }; p.events().start(one); p.it.release(); p.events().end(one, '把标题改短'); await p.settle(); assert.ok(has(p, 'here'), order.join());
  }
});

test('left before the microphone was there, and listened again at once: the second one counts, and the first asks for nothing', async () => {
  const opens = []; const p = page({ opens: () => new Promise(done => opens.push(done)) }); const first = p.it.listen(); await p.settle(); p.it.leave(); const second = p.it.listen(); await p.settle(); assert.equal(opens.length, 2); opens[0](); await p.settle(); assert.equal(p.edge.state, 'starting', 'the second one is still waiting'); opens[1]();
  assert.deepEqual([await first, await second], [false, true]); await p.settle(); assert.equal(p.edge.state, 'open');
  const q = page(), early = q.it.listen(); q.it.leave(); assert.equal(await early, false); await q.settle(); assert.deepEqual(q.did('open mic'), []);
  let hands = null; const r = page({ opens: () => (hands ? new Promise(done => hands.push(done)) : null) }); await r.it.listen(); hands = []; r.it.leave(); void r.it.listen(); r.it.leave(); void r.it.listen(); await r.settle(); hands[1](); await r.settle(); hands[0](); await r.settle(); assert.equal(r.log.filter(([what]) => ['open mic', 'mute', 'shut'].includes(what)).at(-1)[0], 'open mic', 'the one that was given up does not close the microphone of the other');
});

test('an answer that came to its end while the next sentence was spoken was not cut short; after one that was cut off, the next answer is shown', async () => {
  const p = page({ service: true }); await p.it.listen(); await p.say('几点了'); p.it.said('现在', false); const next = { id: 9, at: 9 }; p.events().start(next); p.events().words(next, '谢', { settled: false }); p.it.said('现在四点。', true); p.events().end(next, '谢谢'); await p.settle(); assert.deepEqual([...p.did('box'), ...p.did('here')], []);
  const m = page({ service: true }); await m.it.listen(); await m.say('把标题改短'); m.it.said('我', false); const more = { id: 9, at: 9 }; m.events().start(more); m.events().words(more, '再', { settled: false }); m.it.said('我明白了。', true); assert.deepEqual(m.line.acts.map(act => act.label), ['talk.handOn'], 'whoever said it can still hand it on'); await m.press('talk.handOn'); m.events().end(more, '再加粗'); await m.settle(); assert.equal(m.did('here').filter(([words]) => words === '把标题改短').length, 1); assert.deepEqual(m.did('box'), []);
  const gone = await withService('好'), last_ = { id: 9, at: 9 }; gone.events().start(last_); gone.events().words(last_, '再', { settled: false }); gone.it.said('好的。', true); assert.equal(gone.line.acts.length, 1); gone.events().pause(last_); assert.ok(!gone.line?.acts?.length, 'it went on by itself: no button is left'); await gone.settle(); assert.equal(gone.did('here').length, 1);
  const q = page({ service: true }); await q.it.listen(); await q.say('做得怎么样了'); q.it.called({ id: 'a', name: 'ask_progress' }); q.it.unfounded('done', false); await q.settle(); q.it.said('周报还在做。', true); assert.equal(q.line.text, 'talk.says:如意');
  const s_ = await withService('好的，'); await s_.say('停', { partial: '停' }); assert.ok(has(s_, 'box')); assert.equal(s_.line.text, 'talk.takenBack', 'and it says so');
});

test('what it says ends before the words are known, or while something is heard that was nothing: the button is there all the same', async () => {
  const p = page({ service: true }); await p.it.listen(); const one = { id: 1, at: 1 }; p.events().start(one); p.events().words(one, '把标题', { settled: false }); p.events().pause(one); p.it.said('好的，没问题。', true); p.events().end(one, '把标题改短'); await p.settle();
  assert.equal(p.line.text, 'talk.says:如意'); await p.press('talk.handOn'); assert.ok(has(p, 'here'));
  for (const when of ['before', 'after']) {
    const q = await withService('好的，'), next = { id: 9, at: 9 }; q.events().start(next); q.events().words(next, '嗯', { settled: false }); if (when === 'before') q.it.said('好的。', true); q.events().nothing(next); if (when === 'after') q.it.said('好的。', true); await q.settle();
    await q.press('talk.handOn'); assert.ok(has(q, 'here'), when);
  }
  const wrong = page({ service: true }); await wrong.it.listen(); const two = { id: 2, at: 2 }; wrong.events().start(two); wrong.events().words(two, '改短', { settled: false }); wrong.events().pause(two); wrong.it.said('标题已经', false); wrong.it.unfounded('done', true); wrong.events().end(two, '把标题改短'); await wrong.settle();
  assert.equal(wrong.line.text, 'talk.byRecord', 'and a wrong "done" is not shown again'); await wrong.press('talk.handOn'); assert.ok(has(wrong, 'here'));
});

test('said here, and another program is in front before the words are known: that does not open the minute without the name', async () => {
  for (const how of ['held', 'named']) {
    const p = page(); await p.it.listen(); const one = { id: 1, at: 1 }; if (how === 'held') await p.it.hold(); p.events().start(one); if (how === 'held') { p.events().held(one); p.it.release(); }
    p.front = false; p.events().end(one, how === 'held' ? '把标题改短' : '如意，把标题改短'); await p.settle(); assert.ok(has(p, 'here'), how);
    await p.pass(20000); await p.say('旁边的人在说话'); assert.equal(p.did('here').length, 1, how);
  }
});

test('waiting for the page to write the answer: by the clock, also for the first answer of a thread, and not after live talk was switched off', async () => {
  const at = { kind: 'thread', id: 'a', title: '三张表', turn: 4, runs: false }, done = [{ ...ROWS[0], turn: 5, mark: 'done', says: '改短了。' }];
  const p = page({ place: at }); await p.it.listen(); await p.say('把标题改短'); p.rows = done; for (let i = 0; i < 60; i += 1) p.it.news(); assert.deepEqual([p.did('read').length, p.did('say').length], [0, 0], 'the list was drawn sixty times in one moment'); p.last = 'key'; await p.pass(300); assert.deepEqual(p.did('read'), [['key', 3]]);
  const first = page({ place: at }); first.last = ''; await first.it.listen(); await first.say('把标题改短'); first.rows = done; first.it.news(); assert.equal(first.did('say').length, 0); first.last = 'key'; await first.pass(300); assert.deepEqual(first.did('read'), [['key', 3]]);
  const off = page({ place: at }); await off.it.listen(); await off.say('把标题改短'); off.rows = done; off.it.news(); off.it.leave({ remember: false, atOnce: true }); off.last = 'key'; await off.pass(300); await off.pass(11000); assert.deepEqual([...off.did('read'), ...off.did('say')], []);
  const away = page({ place: at }); await away.it.listen(); await away.say('把标题改短'); away.place = { kind: 'thread', id: 'b', title: '产品页翻译', turn: 5 }; away.last = 'of b'; away.rows = [done[0], ROWS[1]]; away.it.news(); assert.deepEqual([away.did('read').length, away.did('say').length], [0, 1], 'another thread is in view: its last answer is not this one');
  const other = page({ place: at, aimed: { to: 'thread', id: 'b', by: 'name' } }); await other.it.listen(); await other.say('产品页翻译，短一点'); await other.pass(3100); other.reading = ''; other.place = { kind: 'thread', id: 'b', title: '产品页翻译', turn: 5 }; other.last = 'old of b'; other.rows = [ROWS[0], { ...ROWS[1], turn: 6, mark: 'done', says: '好了。' }]; const before_ = other.did('say').length; other.it.news(); assert.deepEqual([other.did('read').length, other.did('say').length - before_], [0, 1], 'it came into view later: nobody knows what stood there');
});

test('the look is changed in the same moment: the words stand in the box all the same', async () => {
  const had = globalThis.document, node = () => new Proxy({ classList: { add() {}, remove() {}, toggle() {} }, style: {}, dataset: {} }, { get: (own, name) => (name in own ? own[name] : name === 'parentNode' ? null : () => null), set: (own, name, value) => { own[name] = value; return true; } });
  globalThis.document = { createElement: node, createElementNS: node, createTextNode: node, addEventListener() {}, querySelectorAll: () => [] };
  try {
    const { createTalkFace } = await import(pathToFileURL(path.resolve(__dirname, '../../ruyi-workbench/app/public/js/talk-face.js')).href), told = [], box = { value: '写了一半', dispatchEvent: event => told.push(event.type) };
    createTalkFace({ t: key => key, seat: () => null, field: () => box, onTargets() {} }).keep('把标题改短'); assert.equal(box.value, '写了一半\n把标题改短'); assert.deepEqual(told, ['input']);
    const keep = (value, ...words) => { box.value = value; createTalkFace({ t: key => key, seat: () => null, field: () => box, onTargets() {} }).keep(...words); return box.value; };
    assert.equal(keep('写了一半\n把标题', '把标题改短', '把标题'), '写了一半\n把标题改短', 'the whole sentence takes the place of its first half'); assert.equal(keep('把标题\n还有一件', '把标题改短', '把标题'), '把标题改短\n还有一件');
    assert.equal(keep('把标题改长', '把标题改短', '把标题'), '把标题改长', 'changed by hand meanwhile'); assert.equal(keep('', '把标题改短', '把标题'), '', 'sent meanwhile'); assert.equal(keep('', '把标题改短'), '把标题改短');
  } finally { globalThis.document = had; }
});
