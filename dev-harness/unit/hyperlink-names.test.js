'use strict';
// What a work is called (3.5, src/04jua): out of the words of the person without a model, what counts as a name, the numbers of
// equal names, what a sound is called, and why a motion job failed (src/04jyh). The way of a name from the call to the page:
// hyperlink-work-names.e2e.js.
require('../lib/self-isolate-home');
const { test } = require('node:test'), assert = require('node:assert/strict');
const { HyperLinkNames: Names, RuyiMotionCauses: Causes } = require('../lib/server-internals').loadServerInternals(['HyperLinkNames', 'RuyiMotionCauses']);

test('a name out of what was said: the opening goes, up to the first mark, at most eight characters', () => {
  for (const [said, name] of Object.entries({
    '再来一个走路': '走路', '我还想要一个很累的走路': '很累的走路', '来个后空翻': '后空翻', '跳高一点': '跳高一点', '再慢一点': '慢一点', '坐到椅子上': '坐到椅子上', '原地跳一下': '原地跳', '再给我一版开心一点的': '开心一点',
    '帮我的小游戏做一套动作。先来一个挥手打招呼，给我三种看看': '挥手打招呼', '第二种好，手再举高一点': '手再举高一点', '最后做一个两个人握手': '两个人握手', '从背后拔剑，砍一下': '从背后拔剑', '胳膊也要跟着摆动起来才行': '胳膊也要跟着摆动',
    '做饭的动作': '做饭的动作', '画一只猫': '猫', '给角色加一把剑': '给角色加一把剑', 'Please make me a wave hello, three versions': 'wave hello', 'another walk cycle for a tired old man': 'walk cycle',
    '好的': '', '嗯，继续': '', '帮我做一个动作': '', 'motion': '', '': '', '。。。': '',
  })) assert.equal(Names.fromWords(said), name, said);
  assert.equal(Names.fromWords('照着 C:\\Users\\me\\walk.mp4 做一个跑步').includes('Users'), false, 'no path gets into a name');
  assert.ok([...Names.fromWords('啊'.repeat(5000))].length <= 8);
  for (const odd of [null, undefined, 5, {}, ['x'], '\u202e\u200b']) assert.equal(Names.fromWords(odd), '');
});

test('what a call may say: a name that says something, one line, and a reference; a person may call it anything', () => {
  const ref = 'rlink:' + 'a'.repeat(32) + ':0';
  assert.deepEqual(Names.given({ name: ' 挥手 ', change: '手举得\n更高', from: ref, more: 1 }), { name: '挥手', change: '手举得 更高', from: ref });
  for (const name of ['候选 1', '动作', '版本3', 'take 2', '12', 'kimodo_generate', 'Motion', '\u200b', '', 7, null]) assert.equal(Names.given({ name }), null, String(name));
  assert.deepEqual(Names.given({ name: '动作1' }, true), { name: '动作1' });
  assert.equal(Names.given({ name: '\u200b ' }, true), null);
  assert.equal([...Names.given({ name: '走'.repeat(99) }).name].length, 40);
  assert.equal(Names.given({ from: 'C:\\x' }), null);
  for (const odd of [null, 'x', 3, ['挥手']]) assert.equal(Names.given(odd), null);
  assert.deepEqual(Names.apart({ a: 1, rlinkWork: { name: '挥手' } }), [{ a: 1 }, { name: '挥手' }]);
  assert.deepEqual(Names.apart({ a: 1, rlinkWork: 'nonsense' }), [{ a: 1 }, null], 'the component never sees it, whatever it was');
  assert.deepEqual(Names.apart(undefined), [undefined, null]);
});

test('sounds go by their beginning, files by their own name', () => {
  assert.deepEqual(['你好呀，欢迎来到这里', '快跟我来！', 'Good morning everybody, how are you', '', '我们今天要说的是一件很长很长的事'].map(Names.spoken), ['你好呀', '快跟我来', 'Good morning everybody', '', '我们今天要说的是']);
  assert.deepEqual(['村口.png', 'image_01.png', 'speech.mp3', 'output-2.mp4', '快跟我来.v2.mp3', 'village_at_night.png', undefined].map(Names.stem), ['村口', '', '', '', '快跟我来.v2', 'village at night', '']);
});

test('the second of the same name has a number, several people of one scene are one work, a cut knows its source', async () => {
  const row = (run, created, more) => ({ run: run.repeat(32), jobId: 'j' + run, profile: 'motion', created, artifacts: [], ...more }), file = (r, i, more) => ({ ref: 'rlink:' + r.run + ':' + i, path: r.jobId + '/' + i, sha256: String(i).repeat(64), ...more });
  const a = row('a', 3), b = row('b', 1), c = row('c', 2), d = row('d', 4, { sources: ['jb/0'], sourceHashes: { 'jb/0': '0'.repeat(64) } });
  const works = [{ row: a, a: file(a, 0) }, { row: b, a: file(b, 0) }, { row: c, a: file(c, 0, { performer: 'anna' }) }, { row: c, a: file(c, 1, { performer: 'ben' }) }, { row: d, a: file(d, 0) }, { row: row('e', 9) }];
  const names = { a: '挥手', b: '挥手', c: '挥手', d: '快挥手', e: '挥手' }, work = await Names.called(works, r => ({ name: names[r.run[0]], by: 'model' }));
  assert.deepEqual(works.map(w => work(w.row, w.a).n || 1), [3, 1, 2, 2, 1, 1], 'by when they were made, and work in progress takes none');
  const threads = await Names.called(works, r => ({ name: names[r.run[0]], by: 'model' }), async () => new Map([[b.run, { words: 'x', thread: 'other' }]]));
  assert.deepEqual(works.map(w => threads(w.row, w.a).n || 1), [2, 1, 1, 1, 1, 1], 'and within one thread');
  assert.deepEqual(work(d, works[4].a).from, { ref: works[1].a.ref, name: '挥手' });
  assert.equal(work(a, { ref: 'other' }), undefined);
  const two = [{ name: '挥手' }, { name: '挥手', n: 2 }, { name: '挥手高', n: 2 }];
  assert.deepEqual(Names.exactly('挥手 2', two, x => x), [two[1]]); assert.deepEqual(Names.exactly('挥手', two, x => x), two); assert.deepEqual(Names.exactly('没有 7', two, x => x), two);
});

test('why a motion job failed: the sentences of the engine become its own codes, and an unknown one is no reason', () => {
  const read = (error, more) => Causes.read({ error, ...more });
  assert.deepEqual(read('GPU preflight: 1800 MiB free, 2048 + 512 MiB required. Close other GPU apps or request device=cpu.'), { code: 'gpu_memory', value: 1800, limit: 2560, unit: 'MiB' });
  for (const [error, code, more] of [['GPU busy. Retry later or request CPU.', 'gpu_busy'], ['GPU queue full', 'gpu_queue_full'], ['CUDA requested but unavailable', 'cuda_unavailable'], ['CUDA out of memory. Tried to allocate 2.10 GiB.', 'gpu_out_of_memory'],
    ['[Errno 28] No space left on device', 'disk_full'], ['Worker startup failed', 'worker_not_started'], ['This job never started. Nothing was computed or written.', 'worker_never_started', { code: 'motion.worker_stopped' }],
    ['Worker stopped before it finished.', 'worker_stopped', { code: 'motion.worker_stopped' }], ['x', 'prompt_batch_timeout', { code: 'motion.prompt_batch_timeout' }], ['Prompt batch failed. Inspect the local job log.', 'prompt_batch_failed']])
    assert.deepEqual(read(error, more), { code }, error);
  assert.deepEqual(read('Motion did not meet the numerical thresholds within the requested budget.', { quality: { attempts: [1, 2, 3, 4] } }), { code: 'quality_rejected', value: 4 });
  assert.deepEqual(read('whatever', { cause: { code: 'gpu_memory', value: 5, limit: 9, unit: 'MiB', text: 'a sentence' } }), { code: 'gpu_memory', value: 5, limit: 9, unit: 'MiB' }, 'the word of the engine itself comes first');
  for (const nothing of [read('C:\\secret\\file is broken'), read(''), Causes.read(null), read('x', { cause: { code: 'Not A Code' } })]) assert.equal(nothing, undefined);
});
