'use strict';
// The bundled voice component without any process: text, casting, markup, sound arithmetic, mouth shapes, subtitles.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const lib = name => require(path.join(__dirname, '..', '..', 'ruyi-workbench', 'components', 'voice', 'lib', name));
const text = lib('text'), audio = lib('audio'), mouth = lib('mouth'), subtitles = lib('subtitles'), { parseWav } = lib('speech');
const { VOICES } = require('../lib/fake-speech-helper');
const plan = (lines, extra) => text.plan(text.request({ lines, ...extra }), VOICES);
const heard = made => made.lines.map(line => line.runs.map(run => line.clean.slice(run.from, run.to).trim() + '|' + run.voice.call));

test('cleaning keeps every position: pictures, tags, breaks and broken characters become blanks', () => {
  for (const [raw, want] of [['好😀的', '好  的'], ['a<break time="1s"/>b', 'a                  b'], ['x\u0007\u200by', 'x  y'], ['\ud83d走', ' 走'], ['5 < 6 & 7 > 2', '5 < 6 & 7 > 2'], ['一\r\n二', '一， 二'], ['one.\ntwo\nthree', 'one. two,three']]) {
    assert.equal(text.clean(raw), want);
    assert.equal(text.clean(raw).length, raw.length, JSON.stringify(raw));
  }
  for (const [raw, yes] of [['……', false], ['?!', false], ['', false], ['😀', false], ['3', true], ['嗯', true], ['ok', true]]) assert.equal(text.speakable(text.clean(raw)), yes, raw);
});

test('a line is cut where the language changes, a short foreign word stays', () => {
  assert.deepEqual(heard(plan(['你好，我们走吧。'])), [['你好，我们走吧。|Lan']]);
  assert.deepEqual(heard(plan(['打开 Blender，然后按 OK。'])), [['打开 Blender，然后按 OK。|Lan']], 'one or two words are read by the same voice');
  assert.deepEqual(heard(plan(['He said "please close the door", 你听懂了吗？'])), [['He said "please close the door",|Rose', '你听懂了吗？|Lan']]);
  assert.deepEqual(heard(plan(['他说（please close the door）然后走了'])), [['他说|Lan', '（please close the door）|Rose', '然后走了|Lan']], 'a bracket goes with the words inside it');
  const pieces = text.split('这是 3D 模型 4 号');
  assert.deepEqual(pieces.map(p => p.language), ['zh', 'en', 'zh']);
  assert.equal(pieces[1].from, 2, 'digits that belong to letters go with them');
  assert.deepEqual(text.split('こんにちは世界').map(p => p.language), ['ja'], 'Han characters beside kana are Japanese');
  const all = '混 mixed 文字 and Кириллица 한국어 end.';
  assert.equal(text.split(all).map(p => all.slice(p.from, p.to)).join(''), all, 'the pieces cover the line without a gap');
});

test('speakers get voices of their own, a man and a woman first, then the same voice higher or lower', () => {
  const made = plan([{ text: '你好。', speaker: '甲' }, { text: '你好。', speaker: '乙' }, { text: '你好。', speaker: '丙' }, { text: '走吧。', speaker: '甲' }]);
  assert.deepEqual(made.lines.map(l => l.runs[0].voice.call + ' ' + l.pitch), ['Lan 0', 'Gang 0', 'Lan -2', 'Lan 0']);
  assert.match(made.warnings.join(), /more speakers than voices/);
  assert.equal(made.lines[1].runs[0].twin.call, 'Lan', 'a voice without mouth shapes borrows them from one of the same language');
  const cast = plan([{ text: '你好。', speaker: 'A' }, { text: 'Good morning everybody here.', speaker: 'B' }], { speakers: { A: 'male', B: { gender: 'male', rate: 1.2 } } });
  assert.equal(cast.lines[0].runs[0].voice.call, 'Gang');
  assert.equal(cast.lines[1].runs[0].voice.call, 'Rose');
  assert.equal(cast.lines[1].rate, 1.2);
  assert.match(cast.warnings.join(), /No male voice for English is installed/);
});

test('a wish for a man or a woman still keeps two characters apart, and a voice asked for by name is kept free for its speaker', () => {
  const two = plan([{ text: '你好。', speaker: 'A' }, { text: '你好。', speaker: 'B' }], { speakers: { A: { voice: 'male' }, B: { voice: 'male' } } });
  assert.deepEqual(two.lines.map(l => l.runs[0].voice.call + ' ' + l.pitch), ['Gang 0', 'Gang -2'], 'the same voice, but not the same person');
  const kept = plan([{ text: '你好。', speaker: 'A' }, { text: '你好。', speaker: 'B' }], { speakers: { B: 'Lan' } });
  assert.deepEqual(kept.lines.map(l => l.runs[0].voice.call), ['Gang', 'Lan']);
  assert.deepEqual(plan([{ text: '你好。', speaker: 'constructor' }]).lines[0].runs[0].voice.call, 'Lan', 'any name is just a name');
});

test('a voice is found by name, part of a name or id, and one that cannot read the text gets help', () => {
  for (const name of ['Gang', 'gang', 'Microsoft Gang', 'winrt:FAKE_zhCN_Gang', 'male', '男声']) assert.equal(plan([{ text: '你好。', voice: name }]).lines[0].runs[0].voice.call, 'Gang', name);
  assert.equal(text.shelf(VOICES).length, 3, 'the Desktop twin of a voice is not listed twice');
  assert.equal(plan([{ text: '你好。', voice: 'Microsoft Lan Desktop' }]).lines[0].runs[0].voice.id, 'desktop:FAKE_zhCN_Lan', 'but it can be asked for by its full name');
  assert.throws(() => plan([{ text: '你好。', voice: 'Bob' }]), e => e.code === 'voice_unknown' && /Installed: Lan \(zh-CN, female\)/.test(e.message));
  const helped = plan([{ text: 'Say 你好世界 to them now please.', voice: 'Rose' }]);
  assert.deepEqual(helped.lines[0].runs.map(r => r.voice.call), ['Rose', 'Lan', 'Rose']);
  assert.match(helped.warnings.join(), /Rose cannot read Chinese\. Lan reads that part/);
});

test('a language without a voice is refused with the way to install one, English can be read with an accent', () => {
  assert.throws(() => plan(['Добрый день']), e => e.code === 'voice_missing' && /no voice for Russian/.test(e.message) && /Settings > Time & language > Speech/.test(e.message) && /设置/.test(e.message));
  assert.throws(() => text.plan(text.request({ lines: ['你好'] }), [VOICES[2]]), e => e.code === 'voice_missing' && /Chinese/.test(e.message));
  const accent = text.plan(text.request({ lines: ['请说 please close the door now 好吗'] }), [VOICES[0]]);
  assert.equal(accent.lines[0].runs.length, 1);
  assert.match(accent.warnings.join(), /No voice for English is installed\. Lan reads it with an accent/);
  assert.throws(() => plan(['Guten Tag'], { language: 'de' }), e => e.code === 'voice_missing' && /German/.test(e.message), 'their Latin letters are English only');
});

test('a single foreign letter or word stays with the voice of the sentence, a foreign sentence is refused', () => {
  for (const [line, voice] of [['角度是 π。', 'Lan'], ['厚度 5 μm。', 'Lan'], ['β 版本今天上线。', 'Lan'], ['The alpha channel α is one.', 'Rose'], ['鲜の茶，好喝。', 'Lan'], ['他说了一句 Привет 就走了。', 'Lan'], ['He said 你好 and then he left.', 'Rose']]) {
    const installed = line.startsWith('He said') ? [VOICES[2]] : VOICES, made = text.plan(text.request({ lines: [line] }), installed);
    assert.deepEqual(made.lines[0].runs.map(r => r.voice.call), [voice], line);
  }
  assert.deepEqual(plan(['π', '角度是这样']).lines.map(l => l.runs[0].voice.call), ['Lan', 'Lan'], 'a line of one letter follows the other lines');
  for (const line of ['Добрый день', '他说 Сегодня очень хорошая погода 就走了。', 'こんにちは、今日はいい天気ですね。', 'Привет']) assert.throws(() => plan(['你好', line]), e => e.code === 'voice_missing' && /Russian|Japanese/.test(e.message), line);
  // With a Japanese voice a Japanese sentence is Japanese, a Chinese one with a decorative の is not.
  const more = [...VOICES, { id: 'onecore:FAKE_jaJP_Hana', name: 'Microsoft Hana', language: 'ja-JP', gender: 'female', vendor: 'Microsoft', route: 'sapi' }];
  const who = lines => text.plan(text.request({ lines }), more).lines.map(l => l.runs.map(r => r.voice.call).join());
  assert.deepEqual(who(['你好', '鲜の茶，好喝。']), ['Lan', 'Lan']);
  assert.deepEqual(who(['こんにちは', '東京駅の前']), ['Hana', 'Hana']);
});

test('only real tags are left out, a comparison is read', () => {
  for (const raw of ['当 x<y 而 y>z 时，马上停下。', 'a < b and c > d', 'if (n<max && m>min) stop', '<笑> 好', 'x<b 而 c>z']) { assert.equal(text.clean(raw), raw); assert.deepEqual(plan([raw]).warnings, [], raw); }
  for (const raw of ['<break time="500ms"/>', '</prosody>', '<prosody rate="-10%" pitch=\'+2st\'>', '<b>', '</ b>', '<say-as interpret-as="date">', '<mstts:express-as style="cheerful">', '<BR>']) assert.equal(text.clean('好' + raw + '的'), '好' + ' '.repeat(raw.length) + '的', raw);
});

test('wrong requests are named exactly and cost nothing', () => {
  const refuse = (args, pattern) => assert.throws(() => text.request(args), e => e.code === 'arguments' && pattern.test(e.message), String(pattern));
  refuse({}, /list of 1 to 100/);
  refuse({ lines: [] }, /list of 1 to 100/);
  refuse({ lines: Array(101).fill('a') }, /Split a longer script/);
  refuse({ lines: [{ text: 5 }] }, /lines\[0\]\.text must be a text/);
  refuse({ lines: ['……', '！'] }, /nothing to say/);
  refuse({ lines: [{ text: 'a', speed: 2 }] }, /unknown field speed\. Use text, speaker, voice, rate/);
  refuse({ lines: [{ text: 'a', rate: 9 }] }, /rate must be a number from 0\.5 to 2/);
  refuse({ lines: [{ text: 'a', pauseAfterMs: -1 }] }, /pauseAfterMs/);
  refuse({ lines: [{ text: 'Close the door', emphasis: ['window'] }] }, /"window" does not occur as a word/);
  refuse({ lines: ['x'.repeat(5001)] }, /longer than 5000/);
  refuse({ lines: Array(5).fill('x'.repeat(4900)) }, /limit for one call is 20000/);
  refuse({ lines: ['a'], language: 'english please' }, /language must be a code/);
  assert.equal(text.request({ lines: ['a'], language: '' }).language, undefined);
});

test('stress falls on whole words only', () => {
  const marked = (text, emphasis) => { const line = plan([{ text, emphasis }]).lines[0]; return line.runs.map(run => script(line, run).replace(/<emph>.*?>(?=[^<])/g, '[').replace(/<\/rate><\/pitch><\/emph>/g, ']')).join('|'); };
  const script = (line, run) => text.script(line, run, 'sapi').text;
  assert.equal(marked('Good dogs go to a good place, go!', ['go']), 'Good dogs [go] to a good place, [go]!');
  assert.equal(marked('你好，好的', ['好']), '你[好]，[好]的', 'Chinese has no spaces between words');
  assert.throws(() => text.request({ lines: [{ text: 'Good dogs', emphasis: ['go'] }] }), /"go" does not occur/);
});

test('markup keeps every position, reserved characters never become entities', () => {
  const line = plan([{ text: 'Tom & Bo < 5: close the front door!', pitch: 2, rate: 1.25, emphasis: ['front'] }]).lines[0], run = line.runs[0];
  for (const route of ['sapi', 'winrt']) {
    const spoken = text.script(line, run, route);
    assert.equal(spoken.markup, true);
    assert.doesNotMatch(spoken.text.replace(/<[^>]*>/g, ''), /[&<>]/);
    for (const word of ['Tom', 'close', 'front', 'door']) assert.equal(line.clean.substr(spoken.where(spoken.text.indexOf(word)), word.length), word, route + ' ' + word);
  }
  assert.equal(text.script(line, run, 'sapi').rate, 2, '1.25 is the second step of SAPI');
  assert.equal(text.script(line, run, 'sapi').text.startsWith('<pitch absmiddle="4">'), true, 'two semitones are four of its steps');
  const plain = plan(['Tom & Bo < 5']).lines[0], untouched = text.script(plain, plain.runs[0]);
  assert.deepEqual([untouched.markup, untouched.text], [false, 'Tom & Bo < 5']);
});

const sine = (hz, rate, ms, level) => Int16Array.from({ length: rate * ms / 1000 }, (_, i) => Math.round(level * Math.sin(2 * Math.PI * hz * i / rate)));
const power = (x, rate, hz) => { let a = 0, b = 0; for (let i = 0; i < x.length; i++) { a += x[i] * Math.cos(2 * Math.PI * hz * i / rate); b += x[i] * Math.sin(2 * Math.PI * hz * i / rate); } return Math.hypot(a, b) * 2 / x.length; };
test('16 kHz becomes 48 kHz without delay, loss or mirror tones', () => {
  for (const rate of [16000, 22050, 24000]) {
    const high = audio.resample(sine(3000, rate, 200, 10000), rate), middle = high.subarray(2400, 7200);
    assert.equal(high.length, 9600);
    assert.ok(Math.abs(power(middle, 48000, 3000) - 10000) < 30, rate + ' keeps the level: ' + power(middle, 48000, 3000));
    assert.ok(power(middle, 48000, rate - 3000) < 5, rate + ' has no mirror tone: ' + power(middle, 48000, rate - 3000));
  }
  const click = new Int16Array(1600); click[800] = 20000;
  const out = audio.resample(click, 16000);
  assert.equal(out.indexOf(Math.max(...out)), 2400, 'a click stays where it was');
});

test('loudness follows ITU-R BS.1770, the limiter never lets a peak through and leaves quiet sound alone', () => {
  const meter = new audio.Loudness(48000);
  meter.add(sine(997, 48000, 5000, 32767 * 0.1));
  assert.ok(Math.abs(meter.value() + 23.0) < 0.1, 'a 1 kHz tone at -20 dBFS is -23 LUFS: ' + meter.value());
  assert.equal(new audio.Loudness(48000).value(), -Infinity);
  const loud = Float32Array.from({ length: 48000 }, (_, i) => (i % 9600 < 300 ? 40000 : 8000) * Math.sin(i / 9)), top = 20000, before = loud.slice();
  audio.limit(loud, top);
  assert.ok(loud.every(v => Math.abs(v) <= top + 1), 'highest ' + Math.max(...loud.map(Math.abs)));
  assert.deepEqual([...loud.subarray(4000, 4200)], [...before.subarray(4000, 4200)], 'sound far from a peak is untouched');
});

test('cuts move every time by what was taken out before it', () => {
  const cut = audio.cutter([[100, 150], [300, 420]]);
  assert.deepEqual([50, 100, 120, 150, 200, 300, 400, 420, 500].map(cut.move), [50, 100, 100, 100, 150, 250, 250, 250, 330]);
  assert.equal(cut.apply(new Int16Array(16000), 16000).length, 16000 - 170 * 16);
  assert.deepEqual(audio.quietParts(audio.levels(Int16Array.from({ length: 16000 }, (_, i) => i < 1600 || i >= 8000 && i < 9600 ? 0 : 5000), 16000), 50), [[0, 100], [500, 600]]);
});

test('every mouth position of Windows has a shape with ARKit, Oculus and drawing names', () => {
  const arkit = new Set(('browDownLeft browDownRight browInnerUp browOuterUpLeft browOuterUpRight cheekPuff cheekSquintLeft cheekSquintRight eyeBlinkLeft eyeBlinkRight eyeLookDownLeft eyeLookDownRight eyeLookInLeft eyeLookInRight eyeLookOutLeft eyeLookOutRight eyeLookUpLeft eyeLookUpRight eyeSquintLeft eyeSquintRight eyeWideLeft eyeWideRight jawForward jawLeft jawOpen jawRight mouthClose mouthDimpleLeft mouthDimpleRight mouthFrownLeft mouthFrownRight mouthFunnel mouthLeft mouthLowerDownLeft mouthLowerDownRight mouthPressLeft mouthPressRight mouthPucker mouthRight mouthRollLower mouthRollUpper mouthShrugLower mouthShrugUpper mouthSmileLeft mouthSmileRight mouthStretchLeft mouthStretchRight mouthUpperUpLeft mouthUpperUpRight noseSneerLeft noseSneerRight tongueOut').split(' '));
  assert.equal(arkit.size, 52);
  const oculus = ['sil', 'PP', 'FF', 'TH', 'DD', 'kk', 'CH', 'SS', 'nn', 'RR', 'aa', 'E', 'ih', 'oh', 'ou'];
  assert.equal(mouth.WINDOWS.length, 22);
  for (const name of mouth.WINDOWS.flatMap(n => n.split(' ')).filter(Boolean)) assert.ok(mouth.SHAPES[name], name);
  for (const [name, shape] of Object.entries(mouth.SHAPES)) {
    assert.ok(oculus.includes(shape.oculus) && /^[A-HX]$/.test(shape.letter), name);
    for (const [key, value] of Object.entries(shape.arkit)) assert.ok(arkit.has(key) && value > 0 && value <= 1, name + ' ' + key);
  }
  assert.equal(new Set(Object.values(mouth.SHAPES).map(s => s.oculus)).size, 14, 'each shape has an Oculus viseme of its own');
});

test('mouth keys cover the sound without a gap, a breath takes the next shape, lips that close are seen in a frame', () => {
  const events = [{ at: 0, ms: 100, shape: 0 }, { at: 100, ms: 40, shape: 12 }, { at: 140, ms: 100, shape: 2 }, { at: 240, ms: 20, shape: 21 }, { at: 260, ms: 100, shape: 11 }];
  const keys = mouth.shapes(events, ms => ms);
  assert.deepEqual(keys.map(k => k[2]), ['rest', 'open', 'closed', 'open', 'wide']);
  assert.deepEqual(keys[1].slice(0, 2), [100, 240]);
  const whole = mouth.cover(mouth.strengths(keys, new Float32Array(80).fill(3000), 5), 500);
  assert.equal(whole[0][0], 0); assert.equal(whole.at(-1)[1], 500);
  for (let i = 1; i < whole.length; i++) assert.equal(whole[i][0], whole[i - 1][1]);
  for (const fps of [24, 30, 60]) {
    const frames = mouth.sample({ durationMs: 500, keys: whole }, fps);
    assert.equal(frames.length, Math.ceil(500 * fps / 1000));
    assert.ok(frames.some(f => f.closed === 1), 'a closure of 20 ms is a full frame at ' + fps);
    assert.ok(frames.every(f => Object.values(f).reduce((s, v) => s + v, 0) <= 1.0001));
  }
});

test('subtitles break long lines at their own punctuation and keep reserved characters', () => {
  const line = (raw, speaker, from = 0) => { const words = [...raw.matchAll(/[\p{L}\p{N}]+/gu)].map((m, i) => ({ from: m.index, to: m.index + m[0].length, startMs: from + i * 300, endMs: from + i * 300 + 250 })); return { text: raw, speaker, words, startMs: from, endMs: words.at(-1).endMs }; };
  const cues = subtitles.captions([line('Tom & Bo <3', 'A<b'), line('First we open the door very slowly, then you get into the car and close it. Ready?', '', 5000)]);
  assert.equal(cues[0].text, 'Tom & Bo <3');
  assert.deepEqual(cues.slice(1).map(c => c.text), ['First we open the door very slowly,', 'then you get into the car and close it.', 'Ready?']);
  for (let i = 1; i < cues.length; i++) assert.ok(cues[i].startMs >= cues[i - 1].endMs && cues[i].endMs > cues[i].startMs);
  assert.match(subtitles.srt(cues), /^1\r\n00:00:00,000 --> 00:00:00,850\r\nTom & Bo <3\r\n\r\n2\r\n00:00:05,000/);
  assert.match(subtitles.vtt(cues), /^WEBVTT\n\n00:00:00\.000 --> 00:00:00\.850\n<v A&lt;b>Tom &amp; Bo &lt;3\n/);
});

test('sound that is not 16-bit mono is refused in words', () => {
  assert.throws(() => parseWav(Buffer.alloc(10)), /no sound/);
  const stereo = Buffer.concat([Buffer.from('RIFF\0\0\0\0WAVEfmt \x10\0\0\0', 'latin1'), Buffer.from([1, 0, 2, 0, 0x80, 0x3e, 0, 0, 0, 0xfa, 0, 0, 4, 0, 16, 0]), Buffer.from('data\0\0\0\0', 'latin1')]);
  assert.throws(() => parseWav(stereo), /unknown format/);
});
