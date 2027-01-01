'use strict';
// Live talk on the server (13ce): who is meant, by rule and by the marks a model writes; which recognizer the open microphone may go to; how the name may sound.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path');
process.env.RUYI_HOME = process.env.WIN_CLAUDE_WORKBENCH_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-talk-aim-'));
const { loadServerInternals } = require('../lib/server-internals');
const { LiveTalkHooks: talk, normalizeConfig, HanziPinyin, PrivacyGateway } = loadServerInternals(['LiveTalkHooks', 'normalizeConfig', 'HanziPinyin', 'PrivacyGateway']);
const ROWS = [{ id: 'a', title: '三张销售表合成周报' }, { id: 'b', title: '产品页翻译' }, { id: 'c', title: '产品页翻译 日文' }, { id: 'd', title: '图' }];

test('a sentence that begins with the whole name of a thread is for that thread, a name inside of it is no address', () => {
  assert.deepEqual(talk.named('产品页翻译，标题短一点', ROWS, 'a'), { to: 'thread', id: 'b' });
  assert.deepEqual(talk.named('让产品页翻译把标题改短', ROWS, 'a'), { to: 'thread', id: 'b' });
  assert.deepEqual(talk.named('产品页翻译日文那个短一点', ROWS, 'a'), { to: 'thread', id: 'c' }, 'the longer name');
  assert.deepEqual(talk.named('三张销售表合成周报，加一张图', ROWS, 'a'), { to: 'here' });
  const short = [{ id: 'x', title: '翻译' }, { id: 'y', title: '周报' }, { id: 'z', title: '图' }];
  for (const [text, id] of [['翻译，日文那版标题太长了', 'x'], ['让翻译，把标题改短', 'x'], ['周报。加一张图', 'y'], ['翻译一下这段', ''], ['周报里加一张图，再改标题', ''], ['图，大一点', ''], ['翻译。', '']]) assert.deepEqual(talk.named(text, short, ''), id ? { to: 'thread', id } : null, 'two signs need a pause: ' + text);
  for (const text of ['把产品页翻译的结果贴到这里来', '像产品页翻译那样排', '产品页翻译', '图，大一点', '翻译做完了吗']) assert.equal(talk.named(text, ROWS, 'a'), null, text);
  assert.deepEqual(talk.named('管家，今天都怎么样了', ROWS, 'a'), { to: 'steward', rest: '今天都怎么样了' });
  assert.equal(talk.named('管家婆软件装一下', ROWS, 'a'), null);
  assert.equal(talk.named('产品页翻译，短一点', [...ROWS, { id: 'e', title: '产品页翻译' }], 'a'), null, 'two of the same name');
});

test('the mark of the thread that looked', () => {
  for (const text of ['M', 'm', ' M ', 'M。是我的活', '「M」', '我想是：M']) assert.equal(talk.readLook(text), 'M', text);
  for (const text of ['B', 'B 不是给我的', 'b.']) assert.equal(talk.readLook(text), 'B', text);
  for (const text of ['', '好的，我来改标题', 'Maybe', 'Because it is mine', null]) assert.equal(talk.readLook(text), '', String(text));
});

test('the mark of the steward', () => {
  const read = (text, here = 'a', sure = false) => talk.readDecision(text, ROWS, here, sure);
  assert.deepEqual(read('2'), { to: 'thread', id: 'b' }); assert.deepEqual(read('1'), { to: 'here' }, 'the one in view, by its number');
  assert.deepEqual(read('?2,3'), { to: 'ask', ids: ['b', 'c'] }); assert.deepEqual(read('？ 2 和 3'), { to: 'ask', ids: ['b', 'c'] });
  assert.deepEqual(read('S'), { to: 'steward' }); assert.deepEqual(read('n\n因为……'), { to: 'new' }); assert.deepEqual(read('B'), { to: 'here' });
  assert.deepEqual(read('X'), { to: 'nobody' }); assert.deepEqual(read('X', 'a', true), { to: 'steward' }, 'it was said to Ruyi: somebody answers');
  assert.deepEqual(read('S', ''), { to: 'steward' }); assert.equal(read('B', ''), null, 'there is no thread in view on his page');
  for (const text of ['9', '?2,9', '?2,2', 'Sure', '给第二个', '', '22']) assert.equal(read(text), null, text);
});

test('the open microphone goes to a component that keeps everything here, and to nothing else', () => {
  const asr = (id, baseUrl) => ({ id, baseUrl, models: [{ id: 'm-' + id, caps: ['asr'] }] }), stays = new Set();
  PrivacyGateway.setHost({ staysHere: id => stays.has(id) });
  const config = { asrProviderId: 'cloud', providers: [asr('cloud', 'https://example.com/v1'), asr('mine', 'http://127.0.0.1:9000/v1'), asr('toolbox-asr-shim', 'http://127.0.0.1:1'), asr('toolbox-asr-stream', 'http://127.0.0.1:2'), { id: 'toolbox-tts', models: [{ id: 'x', caps: ['tts'] }] }] };
  assert.equal(talk.ear(config), null, 'chosen for speech, but it goes out; an address on this computer proves nothing either');
  stays.add('toolbox-asr-shim'); stays.add('toolbox-tts'); assert.equal(talk.ear(config).provider.id, 'toolbox-asr-shim');
  stays.add('toolbox-asr-stream'); assert.equal(talk.ear(config).model, 'm-toolbox-asr-stream', 'the quick one first');
  assert.equal(talk.ear({ providers: [] }), null);
});

test('the name as it may be written by a recognizer', () => {
  const { signs, latin } = talk.soundsOf('如意');
  assert.equal(latin, 'ruyi'); for (const sign of '如茹儒入') assert.ok(signs[0].includes(sign), sign); for (const sign of '意义易忆亿') assert.ok(signs[1].includes(sign), sign);
  assert.ok(!signs[0].includes('主') && !signs[1].includes('玉')); assert.equal(HanziPinyin.readings('如')[0], 'ru');
  assert.deepEqual(talk.soundsOf('Nova'), { signs: ['n', 'o', 'v', 'a'], latin: '' }); assert.deepEqual(talk.soundsOf(''), { signs: [], latin: '' });
});

test('off as shipped, and a wrong value never switches anything on', () => {
  const first = normalizeConfig(null).config;
  assert.deepEqual([first.liveTalk, first.liveTalkWay, first.liveTalkName, first.liveTalkUnnamed, first.liveTalkAloud], [false, 'ask', '如意', 'look', 'results']);
  const odd = normalizeConfig({ liveTalk: 'yes', liveTalkWay: 'always', liveTalkName: '  <b>小如意</b>！ ', liveTalkUnnamed: 1, liveTalkAloud: null }).config;
  assert.deepEqual([odd.liveTalk, odd.liveTalkWay, odd.liveTalkName, odd.liveTalkUnnamed, odd.liveTalkAloud], [false, 'ask', 'b小如意b', 'look', 'results']);
  assert.equal(normalizeConfig({ liveTalkName: '。。' }).config.liveTalkName, '如意');
});
