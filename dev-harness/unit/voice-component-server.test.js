'use strict';
// The bundled voice component as a process, spoken to over MCP, with a fake speech helper. It has to keep the HyperLink
// contract that is written for components of third parties (docs/architecture/ruyi-hyperlink-core-modules.md):
// known ids, sealed files, results that appear at once, jobs that survive the loss of their process.
require('../lib/self-isolate-home');
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), crypto = require('node:crypto');
const { start } = require('../lib/voice-client');
const { LEAD } = require('../lib/fake-speech-helper');
const { parseWav } = require('../../ruyi-workbench/components/voice/lib/speech');
const declaration = require('../../ruyi-workbench/components/voice/component.json').hyperlink;

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-voice-test-')), running = new Set();
const sha = data => crypto.createHash('sha256').update(data).digest('hex');
const keyed = key => sha('ruyi.hyperlink.v1/voice/' + key).slice(0, 32);
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
let folders = 0;
function open(options, studio = path.join(root, 'studio-' + ++folders)) { const client = start(studio, options); client.studio = studio; running.add(client);
  // A busy test machine may need longer than the call waits.
  client.speak = async args => { const r = await client.call('voice_generate', args); return r.state === 'running' ? until(client, r.id) : r; };
  client.closed.then(() => running.delete(client)); return client; }
async function until(client, id, done = state => !['running', 'cancelling'].includes(state)) { for (let i = 0; i < 400; i++) { const now = await client.call('voice_status', { id }); if (done(now.state)) return now; await wait(25); } throw Error('job did not end'); }
const read = (client, artifact) => fs.readFileSync(path.join(client.studio, ...artifact.path.split('/')));
const json = (client, answer, type) => JSON.parse(read(client, answer.rlink.artifacts.find(a => a.type === type)));
after(async () => { for (const client of [...running]) await client.crash(); fs.rmSync(root, { recursive: true, force: true, maxRetries: 6, retryDelay: 200 }); });

test('it speaks MCP: versions, short tool descriptions, errors that keep the connection', async () => {
  const c = open();
  assert.equal((await c.rpc('initialize', { protocolVersion: '2024-11-05' })).result.protocolVersion, '2024-11-05');
  assert.equal((await c.rpc('initialize', { protocolVersion: '1999-01-01' })).result.protocolVersion, '2025-11-25');
  const { tools } = (await c.rpc('tools/list')).result;
  assert.deepEqual(tools.map(t => t.name).sort(), Object.keys(declaration.tools).sort(), 'the declaration names exactly the tools that exist');
  assert.ok(JSON.stringify(tools).length < 2800, 'the descriptions are sent with every request: ' + JSON.stringify(tools).length);
  assert.ok(tools.every(t => t.description.length < 260));
  assert.ok(tools.find(t => t.name === 'voice_generate').inputSchema.properties[declaration.tools.voice_generate.key], 'the request key is an argument');
  c.write('this is not json\n');
  assert.equal((await c.rpc('ping')).result && c.extra[0].error.code, -32700);
  assert.equal((await c.rpc('nonsense')).error.code, -32601);
  assert.equal((await c.rpc('tools/call', { name: 'rm', arguments: {} })).error.code, -32602);
  const failed = await c.rpc('tools/call', { name: 'voice_status', arguments: { id: 'x' } });
  assert.equal(failed.result.isError, true);
  assert.equal(await c.stop(), 0, 'it ends when its input closes');
});

test('one call speaks two characters and returns sealed files with the time of every word', async () => {
  const c = open(), key = crypto.randomBytes(16).toString('hex');
  const r = await c.speak({ idempotencyKey: key, lines: [{ text: '你好，请坐。', speaker: '甲' }, { text: '谢谢 <b>你</b>！5 < 6 & 😀', speaker: '乙', pauseAfterMs: 1000 }, 'Good morning to all of you.'] });
  assert.equal(r.state, 'done', JSON.stringify(r));
  assert.equal(r.id, keyed(key), 'the workbench can work out the id from the key');
  assert.deepEqual(r.cast.map(x => [x.speaker, x.voice]), [['甲', 'Lan'], ['乙', 'Gang'], [undefined, 'Rose']]);
  // ---- the receipt, checked against the contract ----
  const link = r.rlink, [master] = link.artifacts;
  assert.deepEqual([link.schema, link.profile, link.operation], ['ruyi.hyperlink.v1', 'voice', 'voice_generate']);
  assert.ok(link.checks.some(x => declaration.checks.integrity.includes(x.name) && x.status === 'passed') && link.checks.every(x => x.status === 'passed'), JSON.stringify(link.checks));
  assert.deepEqual([master.role, master.type, link.artifacts.filter(a => a.role === 'master').length], ['master', declaration.files.master[0], 1]);
  for (const a of link.artifacts) {
    assert.match(a.path, new RegExp('^' + declaration.files.roots[0] + '/' + r.id + '/out/[a-z0-9-]+\\.[a-z]+$'));
    assert.match(a.type, /^[a-z][a-z0-9_.-]{0,47}$/); assert.match(a.role, /^[a-z][a-z0-9_.-]{0,47}$/);
    const bytes = read(c, a);
    assert.deepEqual([bytes.length, sha(bytes)], [a.bytes, a.sha256], a.path);
  }
  assert.equal(new Set(link.artifacts.map(a => a.path)).size, link.artifacts.length);
  assert.deepEqual([link.timeline.unit, link.timeline.precision, link.timeline.durationMs], [declaration.clock.unit, 'word', r.durationMs]);
  assert.deepEqual([master.name, link.artifacts.at(-3).name, link.artifacts.at(-1).name], ['甲 (Lan), 乙 (Gang), Rose', '甲 · 1', 'Rose · 3'], 'a list can tell the files apart');
  // ---- the sound ----
  const sound = parseWav(read(c, master));
  assert.equal(sound.rate, 48000);
  assert.equal(sound.samples.length, r.durationMs * 48);
  const energy = (from, to) => { let peak = 0; for (let i = Math.round(from * 48); i < to * 48; i++) peak = Math.max(peak, Math.abs(sound.samples[i] || 0)); return peak; };
  const timings = json(c, r, 'voice.timings'), words = timings.lines.flatMap(l => l.words);
  assert.deepEqual(words.map(w => w.text), ['你好', '请坐', '谢谢', '你', '5', '6', 'Good', 'morning', 'to', 'all', 'of', 'you']);
  assert.deepEqual(link.timeline.segments, words.map(({ startMs, endMs }) => ({ startMs, endMs })), 'cue n of the timeline is word n');
  for (const [i, w] of words.entries()) {
    assert.equal(w.index, i);
    assert.ok(energy(w.startMs + 5, w.endMs - 5) > 3000, w.text + ' sounds in its time');
    const before = words[i - 1];
    if (!before || w.startMs - before.endMs > 40) assert.ok(energy(w.startMs - 30, w.startMs - 2) < 200 && energy(w.startMs, w.startMs + 12) > 1000, w.text + ' starts where its sound starts');
  }
  const [one, two, three] = timings.lines;
  assert.equal(two.startMs - one.endMs, 400, 'the usual pause between two lines');
  assert.equal(three.startMs - two.endMs, 1000, 'pauseAfterMs is the silence that is heard');
  assert.ok(one.words[1].startMs - one.words[0].endMs <= 230, 'a comma does not stop the speaker for longer than a breath');
  assert.ok(energy(0, 40) === 0 && energy(r.durationMs - 100, r.durationMs) === 0, 'silence at both ends');
  assert.equal(two.text, '谢谢 <b>你</b>！5 < 6 & 😀');
  assert.match(r.warnings.join(' '), /the tag <b> was left out/);
  // ---- one file per line, each a piece of the whole ----
  for (const line of timings.lines) {
    const a = link.artifacts.find(x => x.path.endsWith('/' + line.file.name)), piece = parseWav(read(c, a));
    assert.deepEqual([a.startMs, a.durationMs, a.role], [line.file.startMs, line.file.durationMs, 'line']);
    assert.deepEqual(piece.samples, sound.samples.slice(a.startMs * 48, (a.startMs + a.durationMs) * 48), line.file.name + ' is that piece of the whole');
    assert.equal(line.startMs - a.startMs, 60);
  }
  // ---- mouth, subtitles ----
  const mouth = json(c, r, 'voice.mouth');
  assert.deepEqual([mouth.schema, mouth.durationMs, mouth.audio.sha256, mouth.source], ['ruyi.voice.mouth.v1', r.durationMs, master.sha256, 'windows']);
  assert.ok(mouth.keys[0][0] === 0 && mouth.keys.at(-1)[1] === r.durationMs && mouth.keys.every((k, i) => !i || k[0] === mouth.keys[i - 1][1]));
  for (const w of words) assert.ok(mouth.keys.some(k => k[2] === 'closed' && Math.abs(k[0] - w.startMs) <= LEAD + 5), 'the lips of ' + w.text + ' close at its start, also for the voice that borrowed them');
  assert.match(String(read(c, link.artifacts.find(a => a.path.endsWith('.vtt')))), /<v 甲>你好，请坐。/);
  assert.match(r.lines[0].words, /^0:你好@60-\d+ 1:请坐@/, 'the answer names the cue of each word');
  assert.ok(r.folder.endsWith(path.join(r.id, 'out')) && !JSON.stringify(link).includes('你好'), 'no spoken word is in the receipt');
  await c.stop();
});

test('the same key is the same job, another request with it is refused, nothing runs twice', async () => {
  const log = path.join(root, 'same.log'), c = open({ fake: { log } }), key = 'k'.repeat(20), ask = { idempotencyKey: key, lines: ['你好'] };
  const [a, b] = await Promise.all([c.speak(ask), c.speak(ask)]);
  assert.deepEqual([a.state, b.state, a.id === b.id, a.rlink.artifacts[0].sha256 === b.rlink.artifacts[0].sha256], ['done', 'done', true, true]);
  const spoken = () => fs.readFileSync(log, 'utf8').match(/"speak"/g).length;
  assert.equal(spoken(), 1);
  assert.equal((await c.speak(ask)).state, 'done');
  assert.equal(spoken(), 1);
  const other = await c.speak({ ...ask, lines: ['再见'] });
  assert.deepEqual([other.ok, other.code, other.executed], [false, 'voice.key_used', false]);
  const again = await c.speak({ lines: ['你好'] });
  assert.ok(again.id !== a.id && again.rlink.artifacts[0].sha256 === a.rlink.artifacts[0].sha256, 'the same script gives the same bytes');
  await c.stop();
});

test('asking at the very moment a job finishes gives running or done, never a fault and never a second run', async () => {
  const c = open(), seen = new Set();
  for (let round = 0; round < 12; round++) {
    const key = 'round-number-' + round, id = keyed(key);
    let over = false;
    const job = c.call('voice_generate', { idempotencyKey: key, lines: ['你好'] }).finally(() => { over = true; });
    const ask = async () => { while (!over) { const now = await c.call('voice_status', { id }); if (now.code !== 'voice.not_found') seen.add(now.state + (now.code ? ' ' + now.code : '')); } };
    await Promise.all([job, ...Array.from({ length: 12 }, ask)]);
    await wait(30);
    assert.deepEqual(fs.readdirSync(path.join(c.studio, 'jobs', id)).filter(n => /^claim/.test(n)), ['claim-1.json'], 'round ' + round);
  }
  assert.deepEqual([...seen].filter(s => !['running', 'done'].includes(s)), []);
  await c.stop();
});

test('refused requests leave no job behind', async () => {
  const c = open();
  for (const [args, code, pattern] of [[{}, 'voice.arguments', /1 to 100/], [{ lines: ['……'] }, 'voice.arguments', /nothing to say/], [{ lines: [{ text: '你好', voice: 'Bob' }] }, 'voice.voice_unknown', /Installed: Lan/],
    [{ lines: ['Добрый день'] }, 'voice.voice_missing', /Settings/], [{ lines: ['a'], idempotencyKey: '../../x' }, 'voice.arguments', /idempotencyKey/]]) {
    const r = await c.speak(args);
    assert.deepEqual([r.ok, r.code, r.executed], [false, code, false], JSON.stringify(r));
    assert.match(r.error, pattern);
  }
  const lost = await c.call('voice_status');
  assert.equal(lost.code, 'voice.arguments');
  assert.match(lost.error, /hyperlink.*"action":"list".*"profile":"voice"/, 'jobs of other projects are not listed, the way to the own ones is named');
  assert.equal(fs.existsSync(path.join(c.studio, 'jobs')) ? fs.readdirSync(path.join(c.studio, 'jobs')).length : 0, 0);
  for (const id of ['../../etc', 'a'.repeat(31), 7]) assert.equal((await c.call('voice_status', { id })).code, 'voice.arguments');
  assert.equal((await c.call('voice_status', { id: 'a'.repeat(32) })).code, 'voice.not_found');
  assert.equal((await c.call('voice_cancel', { id: 'b'.repeat(32) })).code, 'voice.not_found');
  await c.stop();
});

test('silent lines are pauses, long scripts and long lines work, a voice that skips text is reported', async () => {
  const c = open();
  const r = await c.speak({ lines: ['……', '你好', '', { text: '……', pauseAfterMs: 900 }, '再见'] });
  assert.equal(r.state, 'done');
  assert.deepEqual(r.lines.map(l => l.line), [2, 5]);
  assert.equal(r.lines[0].startMs, 600, 'a pause before the first line is kept');
  assert.equal(r.lines[1].startMs - r.lines[0].endMs, 600 + 900, 'silent lines are the pause, they do not add to the usual one');
  assert.equal(r.warnings.length, 3);
  const many = await c.speak({ lines: Array.from({ length: 100 }, (_, i) => ({ text: '第' + i + '句', speaker: i % 2 ? '甲' : '乙', rate: 2, pauseAfterMs: 60 })) });
  const done = many.state === 'done' ? many : await until(c, many.id);
  assert.equal(done.rlink.artifacts.length, 105);
  assert.ok(done.lines.length === 100 && done.lines[0].words === undefined && done.more, 'a long result is shortened: ' + JSON.stringify(done.lines[0]));
  assert.equal(done.rlink.timeline.precision, 'word');
  const some = await c.call('voice_status', { id: done.id, lines: [100] });
  assert.match(some.lines[0].words, /^\d+:第@/);
  const long = await c.speak({ lines: [{ text: 'a b c d e f g h i k '.repeat(110), rate: 2 }] }), end = long.state === 'done' ? long : await until(c, long.id);
  assert.equal(end.state, 'done');
  assert.deepEqual([end.rlink.timeline.precision, end.rlink.timeline.segments.length], ['segment', 1], 'more words than a receipt can hold are not cut off, the line is the unit then');
  await c.stop();
  const deaf = open({ fake: { deaf: '你|好' } }), missed = await deaf.speak({ lines: ['你好世界朋友', '走吧'] });
  const check = missed.rlink.checks.find(x => x.name === 'text_spoken');
  assert.deepEqual([check.status, /line 1\b/i.test(check.reason), check.reason.includes('你')], ['failed', true, false], 'the receipt names the line, not the words: ' + check.reason);
  assert.match(missed.warnings.join(), /Line 1: the voice left out "你好"/);
  await deaf.stop();
});

test('a number spoken in parts is one word to its very end, and slow speech still starts words on their sound', async () => {
  const c = open(), r = await c.speak({ lines: ['电话 13800138000，谢谢', { text: '好，等我。', rate: 0.5 }] }), [one, two] = json(c, r, 'voice.timings').lines;
  const phone = one.words.find(w => w.text === '13800138000');
  assert.ok(phone.endMs - phone.startMs >= 1200 + 2 * 100, 'three parts and the rests between them: ' + JSON.stringify(phone));
  assert.ok(one.words[2].startMs - phone.endMs <= 230);
  const sound = parseWav(read(c, r.rlink.artifacts[0])).samples, late = two.words.find(w => w.text.includes('等'));
  let at = Math.round((late.startMs - 200) * 48); while (Math.abs(sound[at]) < 300) at++;
  assert.ok(Math.abs(at / 48 - late.startMs) <= 6, 'the sound starts ' + (at / 48 - late.startMs) + ' ms after the word');
  await c.stop();
});

test('short pauses are kept, a single skipped character is told, a voice without word times still gives usable lines', async () => {
  const c = open(), r = await c.speak({ lines: [{ text: '你好', pauseAfterMs: 150 }, { text: '走吧', pauseAfterMs: 0 }, '好的'] });
  assert.deepEqual([r.lines[1].startMs - r.lines[0].endMs, r.lines[2].startMs - r.lines[1].endMs], [150, 60], 'a quick answer is quick; 60 ms is the shortest');
  const whole = parseWav(read(c, r.rlink.artifacts[0])).samples;
  for (const a of r.rlink.artifacts.filter(x => x.role === 'line')) assert.deepEqual(parseWav(read(c, a)).samples, whole.slice(a.startMs * 48, (a.startMs + a.durationMs) * 48));
  await c.stop();
  const deaf = open({ fake: { deaf: '^[好βb]$' } }), skipped = await deaf.speak({ lines: ['你们，好，走吧', 'β 版本今天上线。'] });
  assert.match(skipped.warnings.join(), /Line 1: the voice left out "好"/);
  assert.match(skipped.warnings.join(), /Line 2: the voice left out "β"/, 'a Greek letter that the voice skips changes the meaning, too');
  await deaf.stop();
  const mute = open({ fake: { mute: true } }), plain = await mute.speak({ lines: ['你好世界', '再见'] });
  assert.deepEqual([plain.state, plain.rlink.timeline.precision, plain.rlink.timeline.segments.length], ['done', 'segment', 2], JSON.stringify(plain));
  assert.deepEqual(plain.rlink.checks.filter(x => x.status !== 'passed').map(x => x.name + ' ' + x.status), ['word_times inconclusive', 'mouth_shapes not_verified']);
  assert.match(plain.rlink.checks.find(x => x.name === 'word_times').reason, /reports no word times/);
  await mute.stop();
});

test('rate, pitch, volume and stress reach the voice', async () => {
  const c = open(), r = await c.speak({ lines: [{ text: '我们走吧' }, { text: '我们走吧', rate: 2 }, { text: '我们走吧', volume: 0.5 }, { text: '我们走吧', emphasis: ['走吧'] }] });
  const file = i => parseWav(read(c, r.rlink.artifacts.filter(a => a.role === 'line')[i])).samples, length = i => r.lines[i].endMs - r.lines[i].startMs, peak = s => s.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  assert.ok(Math.abs(length(1) / length(0) - 0.5) < 0.05, 'twice as fast: ' + length(1) + ' of ' + length(0));
  assert.ok(Math.abs(peak(file(2)) / peak(file(0)) - 0.5) < 0.02);
  assert.ok(length(3) > length(0) + 100, 'the stressed word takes longer');
  assert.ok(r.loudness.peakDb <= -1.4 && r.loudness.lufs > -22 && r.loudness.lufs < -17, JSON.stringify(r.loudness));
  await c.stop();
});

test('a running job tells how far it is, two run at once, and one of them can be stopped', async () => {
  const c = open({ fake: { delayMs: 150 } });
  const lines = Array.from({ length: 40 }, (_, i) => '第' + i + '句走吧');
  const [a, b] = await Promise.all([c.call('voice_generate', { lines }), c.speak({ lines: ['你好', '再见'] })]);
  assert.equal(b.state, 'done', 'a short job does not wait for a long one');
  assert.equal(a.state, 'running');
  assert.ok(a.progress > 0 && a.progress < 1 && a.stage === 'speaking', JSON.stringify(a));
  const stopped = await c.call('voice_cancel', { id: a.id });
  assert.equal(stopped.state, 'cancelled', JSON.stringify(stopped));
  assert.equal((await c.call('voice_status', { id: a.id })).state, 'cancelled');
  assert.deepEqual(fs.readdirSync(path.join(c.studio, 'jobs', a.id)).filter(n => /^(?:work|out)/.test(n)), [], 'no half-made file stays');
  assert.equal((await c.call('voice_cancel', { id: b.id })).state, 'done', 'a finished job stays finished');
  await c.stop();
});

test('more jobs than places wait in line and say so', async () => {
  const c = open({ fake: { delayMs: 150 } }), lines = Array.from({ length: 30 }, (_, i) => '第' + i + '句');
  const all = await Promise.all([1, 2, 3, 4, 5].map(() => c.call('voice_generate', { lines })));
  const queued = all.filter(r => r.stage === 'queued');
  assert.equal(queued.length, 2);
  assert.deepEqual(queued.map(r => r.queue.ahead).sort(), [1, 2], 'each knows its place: ' + JSON.stringify(queued.map(r => r.queue)));
  assert.equal(queued[0].queue.lane, 'cpu');
  assert.equal((await c.call('voice_cancel', { id: queued[0].id })).state, 'cancelled', 'a waiting job can be stopped');
  await c.crash();
});

test('a lost process loses nothing: the same id goes on in the next one and gives the same sound', async () => {
  const key = crypto.randomBytes(16).toString('hex'), lines = Array.from({ length: 24 }, (_, i) => '第' + i + '句走吧');
  const first = open({ fake: { delayMs: 120 } }), pending = first.call('voice_generate', { idempotencyKey: key, lines });
  const job = path.join(first.studio, 'jobs', keyed(key));
  for (let i = 0; !fs.existsSync(path.join(job, 'state.json')) && i < 200; i++) await wait(20);
  await wait(300);
  await first.crash();
  assert.equal((await pending).lost, true, 'the answer never came');
  assert.ok(!fs.existsSync(path.join(job, 'out')), 'nothing half-made looks finished');
  const second = open({}, first.studio);
  const view = await second.call('voice_status', { id: keyed(key) });
  assert.ok(['running', 'done'].includes(view.state), JSON.stringify(view));
  const done = await until(second, keyed(key));
  assert.equal(done.state, 'done');
  assert.deepEqual(fs.readdirSync(job).filter(n => /^work/.test(n)), [], 'the remains of the first process are gone');
  const fresh = await second.call('voice_generate', { lines }), same = fresh.state === 'done' ? fresh : await until(second, fresh.id);
  assert.equal(done.rlink.artifacts[0].sha256, same.rlink.artifacts[0].sha256);
  await second.stop();
});

test('a job of another living process is only watched, and can be stopped from here', async () => {
  const first = open({ fake: { delayMs: 200 } }), lines = Array.from({ length: 40 }, (_, i) => '第' + i + '句走吧');
  const a = await first.call('voice_generate', { lines }), second = open({}, first.studio);
  const seen = await second.call('voice_status', { id: a.id });
  assert.equal(seen.state, 'running', JSON.stringify(seen));
  assert.deepEqual(fs.readdirSync(path.join(first.studio, 'jobs', a.id)).filter(n => /^claim/.test(n)), ['claim-1.json'], 'the second process did not take the work away');
  assert.equal((await second.call('voice_cancel', { id: a.id })).state, 'cancelling');
  assert.equal((await until(second, a.id)).state, 'cancelled');
  await first.stop(); await second.stop();
});

test('a helper that dies fails the job in words, and the next job works', async () => {
  const c = open({ fake: { dieAt: 2, dieOnce: path.join(root, 'died') } });
  const r = await c.speak({ lines: ['你好', '再见'] });
  assert.deepEqual([r.ok, r.state, r.code], [true, 'failed', 'voice.speech_stopped'], JSON.stringify(r));
  assert.match(r.error, /ended in the middle/);
  assert.equal((await c.speak({ lines: ['你好', '再见'] })).state, 'done');
  await c.stop();
});

test('a helper that cannot start means that nothing was done', async () => {
  const c = open({ env: { RUYI_VOICE_HELPER: path.join(root, 'missing.js') } }), r = await c.speak({ lines: ['你好'] });
  assert.deepEqual([r.ok, r.code, r.executed], [false, 'voice.speech_blocked', false], JSON.stringify(r));
  assert.match(r.error, /PowerShell.*administrator/, 'the reason a user can act on');
  assert.ok(!fs.existsSync(path.join(c.studio, 'jobs')));
  await c.stop();
});

test('a single line is stored once, not twice', async () => {
  const c = open(), r = await c.speak({ lines: ['你好', '……'] });
  assert.deepEqual(r.rlink.artifacts.filter(a => a.kind !== 'data' && a.type.startsWith('audio')).map(a => a.role), ['master']);
  assert.deepEqual([json(c, r, 'voice.timings').lines[0].file.name, r.files.includes('line-*.wav')], ['speech.wav', false]);
  await c.stop();
});

test('a heartbeat on its way cannot undo how a job ended', async t => {
  const { Jobs } = require('../../ruyi-workbench/components/voice/lib/jobs'), { problem } = require('../../ruyi-workbench/components/voice/lib/speech');
  const voice = { id: 'a', name: 'Microsoft Lan', language: 'zh-CN', gender: 'female', vendor: '', route: 'sapi' };
  const speech = { voices: async () => [voice], speak: async () => { await wait(8 + Math.random() * 10); throw problem('speech_failed', 'No.'); } };
  const jobs = new Jobs({ root: path.join(root, 'beats'), speech, version: '0', beatMs: 1 });
  // A virus scanner holds the heartbeat back while the end of the job is written.
  const fsp = require('node:fs/promises'), rename = fsp.rename;
  fsp.rename = async (from, to) => { if (to.endsWith('state.json') && /"running"/.test(fs.readFileSync(from, 'utf8'))) await wait(25); return rename(from, to); };
  t.after(() => { fsp.rename = rename; });
  for (let i = 0; i < 12; i++) {
    const r = await jobs.submit({ lines: ['你好'] });
    await wait(40);
    const again = await jobs.status(r.id), folder = jobs.folder(r.id);
    assert.deepEqual([r.state, again.state, fs.readdirSync(folder).filter(n => /^claim/.test(n)).length], ['failed', 'failed', 1], 'round ' + i);
  }
});

test('a changed file ends the delivery, the original brings it back', async () => {
  const c = open(), r = await c.speak({ lines: ['你好'] }), file = path.join(c.studio, ...r.rlink.artifacts[0].path.split('/')), kept = fs.readFileSync(file);
  fs.writeFileSync(file, Buffer.concat([kept.subarray(0, -1), Buffer.from([1])]));
  const bad = await c.call('voice_status', { id: r.id });
  assert.deepEqual([bad.ok, bad.state, bad.code, bad.rlink], [true, 'failed', 'voice.artifact_changed', undefined]);
  fs.rmSync(file);
  assert.match((await c.call('voice_status', { id: r.id })).error, /speech\.wav is missing/);
  fs.writeFileSync(file, kept);
  const receipt = path.join(path.dirname(file), 'receipt.json'), written = fs.readFileSync(receipt);
  fs.writeFileSync(receipt, written.subarray(0, 40));
  const torn = await c.call('voice_status', { id: r.id });
  assert.deepEqual([torn.state, torn.code], ['failed', 'voice.artifact_changed'], 'a torn receipt is a changed file, not an unfinished job: ' + JSON.stringify(torn));
  fs.writeFileSync(receipt, written);
  assert.equal((await c.call('voice_status', { id: r.id })).state, 'done');
  await c.stop();
});

test('without voices the answer says what to install', async () => {
  const c = open({ fake: { voices: [], trouble: 'Access denied.' } });
  const list = await c.call('voice_voices');
  assert.deepEqual(list.voices, []);
  assert.match(list.hint, /Access denied\..*Add voices/);
  const none = await c.speak({ lines: ['你好'] });
  assert.deepEqual([none.code, none.executed], ['voice.voice_missing', false]);
  assert.match(none.error, /Access denied/, 'the reason of Windows is passed on');
  const help = await c.call('voice_voices', { help: true });
  assert.ok(help.lines.length > 4 && help.gestures.length > 4);
  await c.stop();
});
