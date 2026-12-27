'use strict';
// What a work is called (3.5, src/04jbn): out of the words of the person without a model, what counts as a name, the numbers of
// equal names, what a sound is called, and why a motion job failed (src/04jyh). The way of a name from the call to the page:
// hyperlink-work-names.e2e.js.
require('../lib/self-isolate-home');
const { test } = require('node:test'), assert = require('node:assert/strict');
const { HyperLinkNames: Names, RuyiMotionCauses: Causes, HyperLinkShelf, HyperLinkReceipts, createHyperLinkCatalog, RuyiHyperLink } = require('../lib/server-internals').loadServerInternals(['HyperLinkNames', 'RuyiMotionCauses', 'HyperLinkShelf', 'HyperLinkReceipts', 'createHyperLinkCatalog', 'RuyiHyperLink']);

function example(t) {
  const fs = require('node:fs'), path = require('node:path'), dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'work-catalog-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const run = 'a'.repeat(32), a = { ref: 'rlink:' + run + ':0', path: 'wave', sha256: 'd'.repeat(64) };
  const row = { run, identity: 'one', profile: 'motion', state: 'done', artifacts: [a], digest: 'e'.repeat(64) };
  const ctx = { recheckProject: async () => true, searchNames: true }, of = () => ({ isMain: a => a.role !== 'source', onShelf: () => true, makes: () => true }), visible = () => true;
  const config = { dir, ctx, of, lookup: async () => row, read: HyperLinkReceipts.read, trackChains: new Map(), visible };
  const catalog = createHyperLinkCatalog(config), model = createHyperLinkCatalog({ ...config, ctx: {} });
  const save = (expectedRevision, name, more, as = catalog) => as.save({ track: 'library', run, ref: a.ref, digest: row.digest, expectedRevision, work: { name }, ...more });
  const read = async () => {
    const book = await HyperLinkShelf.names({ ctx, catalog, visible, of, files: fs.readdirSync(dir), rows: new Map([[run, row]]) });
    return { work: book.work(row, a), catalog: book.labels(row, a) };
  };
  return { save, read, dir, row, a, model };
}

test('a rename checks the track and revision and cannot be mixed with a timeline edit', async t => {
  const { save, read } = example(t);
  for (const extra of [{ track: 'scene' }, { expectedRevision: -1 }, { layers: [] }, { restoreRevision: 1 }])
    assert.equal((await save(0, 'Wave', extra)).code, 'rlink.range');
  const results = await Promise.all([save(0, 'Wave'), save(0, 'Bow')]);
  assert.deepEqual(results.map(r => r.code || r.ok).sort(), ['rlink.conflict', true]);
  assert.equal((await read()).catalog.revision, 1);
});

test('a reserved empty revision preserves the last complete labels and name', async t => {
  const { save, read, dir, model } = example(t), fs = require('node:fs'), path = require('node:path');
  const labels = { category: 'Dance', tags: ['Opening'], favorite: true };
  assert.ok((await save(0, 'Wave', { catalog: labels })).ok);
  const first = fs.readdirSync(dir).find(file => file.endsWith('-1.json'));
  fs.writeFileSync(path.join(dir, first.replace('-1.json', '-2.json')), '');
  assert.deepEqual(await read().then(v => [v.work?.name, v.catalog.favorite, v.catalog.revision]), ['Wave', true, 2]);
  assert.equal((await save(2, 'Bow', {}, model)).code, 'rlink.named');
  assert.equal((await save(2, 'Turn')).catalog.category, 'Dance');
});

test('an interrupted first rename still allows a new name', async t => {
  const { save, read, dir, row, a } = example(t);
  const key = HyperLinkReceipts.sha(JSON.stringify([row.identity, a.path, a.sha256]));
  require('node:fs').writeFileSync(require('node:path').join(dir, 'catalog-' + key + '-1.json'), '');
  const { catalog } = await read();
  assert.equal(catalog.revision, 1);
  assert.ok(!catalog.unavailable);
  assert.ok((await save(catalog.revision, 'Wave')).ok);
  assert.equal((await read()).work.name, 'Wave');
});

test('search finds earlier titles without copying them into the result', async t => {
  const { save, read, row, a } = example(t);
  await save(0, 'Wave'); await save(1, 'Bow'); await save(2, 'Turn');
  const current = await read();
  assert.equal(current.work.name, 'Turn');
  assert.doesNotMatch(JSON.stringify(current), /Wave|Bow/);
  assert.match(Names.findable(current.work, row, a).join(' '), /Wave/);
});

test('a file on the shelf can be named without making it a master', async t => {
  const { row, a, save, read } = example(t);
  row.profile = 'asset';
  a.role = 'source';
  delete a.path;
  assert.ok((await save(0, 'Scene')).ok);
  assert.equal((await read()).work.name, 'Scene');
  assert.equal(a.role, 'source');
});

test('a label used as the title is protected from automatic renames', async t => {
  const { save, read, model } = example(t);
  assert.ok((await save(0, '', { work: undefined, catalog: { category: '', tags: ['Wave'], favorite: false } })).ok);
  assert.equal((await save(1, 'Jump', {}, model)).code, 'rlink.named');
  assert.equal((await read()).work.name, 'Wave');
});

test('unrelated connectors keep their arguments', async () => {
  const args = { rlinkWork: 'custom', text: 'hello' };
  const result = await RuyiHyperLink.call({ callTool: async (_, sent) => sent }, { serverId: 'unrelated', toolName: 'echo' }, args, { config: { toolbox: { autoDiscover: false } } });
  assert.deepEqual(result, args);
});

test('a name out of what was said: the opening goes, up to the first mark, at most eight characters', () => {
  for (const [said, name] of Object.entries({
    '再来一个走路': '走路', '我还想要一个很累的走路': '很累的走路', '来个后空翻': '后空翻', '跳高一点': '跳高一点', '再慢一点': '慢一点', '坐到椅子上': '坐到椅子上', '原地跳一下': '原地跳', '再给我一版开心一点的': '开心一点',
    '帮我的小游戏做一套动作。先来一个挥手打招呼，给我三种看看': '挥手打招呼', '第二种好，手再举高一点': '手再举高一点', '最后做一个两个人握手': '两个人握手', '从背后拔剑，砍一下': '从背后拔剑', '胳膊也要跟着摆动起来才行': '胳膊也要跟着摆动',
    '做饭的动作': '做饭的动作', '画一只猫': '猫', '给角色加一把剑': '给角色加一把剑', 'Please make me a wave hello, three versions': 'wave hello', 'another walk cycle for a tired old man': 'walk cycle',
    '这个游戏讲的是一个小镇上的邮差，他有包、有信、有自行车。天气很好。现在请做一个后空翻落地': '后空翻落地', 'The game is about a postman. He has a bag. It rains. Now make a backflip that lands well': 'backflip that lands well', '你好，我想要一段走路': '走路',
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
  for (const [sent, kept] of [['转圈', { name: '转圈' }], ['{"name":"挥手","change":"更高"}', { name: '挥手', change: '更高' }], ['{broken', null], ['motion', null], [7, null], [['挥手'], null]])
    assert.deepEqual(Names.apart({ a: 1, rlinkWork: sent }), [{ a: 1 }, kept], 'a word or a text of JSON is taken, too, and the component never sees it: ' + sent);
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

// Works of one thread as called() gets them. `asked` is what the person said, by round.
const round = (thread, asked) => {
  const works = [], words = new Map();
  let clock = 0;
  const make = (n, more = {}) => { const run = String(works.length + 1).padStart(32, '0'), row = { run, jobId: 'j' + (works.length + 1), profile: 'motion', operation: 'kimodo_generate', state: 'done', created: ++clock, thread, round: n, artifacts: [], ...more };
    const a = row.state === 'done' ? { ref: 'rlink:' + run + ':0', path: 'jobs/' + run, sha256: run } : undefined; words.set(run, { words: asked[n], thread, round: n }); works.push({ row, a }); return works.at(-1); };
  const from = w => ({ sources: [w.a.path], sourceHashes: { [w.a.path]: w.a.sha256 } });
  return { works, words, make, from, titles: async (labels = {}, reader) => { const work = await Names.called(works, row => labels[row.jobId], async () => words, reader); return works.map(w => Names.title(work(w.row, w.a))); } };
};

test('several works out of one sentence: each gets its own name out of a list, or none', async () => {
  const asked = { 1: '帮我做一个挥手、一个鞠躬和一个跑步' }, three = round('t', asked);
  for (let i = 0; i < 3; i++) three.make(1);
  assert.deepEqual(await three.titles(), ['挥手', '鞠躬', '跑步']);
  three.make(1);
  assert.deepEqual(await three.titles(), ['', '', '', ''], 'four jobs for three things: nobody knows which is which');
  for (const [said, count, names] of [['帮我做一个挥手、一个鞠躬和一个跑步', 1, ['']], ['帮我做一个挥手、一个鞠躬和一个跑步', 2, ['', '']], ['做三段动作：挥手、鞠躬、跑步', 3, ['挥手', '鞠躬', '跑步']], ['来一个走路，再来一个跑步', 2, ['走路', '跑步']], ['Please make a wave, a bow and a run', 3, ['wave', 'bow', 'run']],
    ['挥手、鞠躬、跑步', 3, ['挥手', '鞠躬', '跑步']], ['做一个挥手、鞠躬和跑步', 3, ['挥手', '鞠躬', '跑步']], ['给我三个动作，挥手、鞠躬、跑步', 3, ['挥手', '鞠躬', '跑步']], ['做一个走路，背着包、拿着信', 1, ['走路']], ['做一个走路，背着包、拿着信', 2, ['', '']],
    ['给角色做几个打架的动作', 2, ['', '']], ['从背后拔剑，砍一下', 1, ['从背后拔剑']], ['帮我的小游戏做一套动作。先来一个挥手打招呼，给我三种看看', 1, ['挥手打招呼']], ['来个后空翻', 1, ['后空翻']]]) {
    const some = round('t', { 1: said }); for (let i = 0; i < count; i++) some.make(1);
    assert.deepEqual(await some.titles(), names, said + ' × ' + count);
  }
  const mixed = round('t', asked); mixed.make(1); mixed.make(1, { operation: 'motion_scene' }); mixed.make(1);
  assert.deepEqual(await mixed.titles(), ['', '', ''], 'different kinds of work are no list');
  const once = round('t', asked); for (let i = 0; i < 3; i++) once.make(1, { created: 5 });
  assert.deepEqual(await once.titles(), ['', '', ''], 'made in the same moment they have no order');
  const labelled = round('t', asked); for (let i = 0; i < 3; i++) labelled.make(1);
  assert.deepEqual(await labelled.titles({ j2: { name: '点头', by: 'model' } }), ['挥手', '点头', '跑步'], 'a name of the call comes first');
});

test('one thing in one sentence: a failed try, and what was made out of the first, are the same thing', async () => {
  const retried = round('t', { 1: '来个后空翻' }); retried.make(1, { state: 'failed' }); retried.make(1);
  assert.deepEqual(await retried.titles(), ['后空翻', '后空翻']);
  const looped = round('t', { 1: '做一个走路循环' }), first = looped.make(1); looped.make(1, { operation: 'motion_loop', ...looped.from(first) });
  assert.deepEqual(await looped.titles(), ['走路循环', '走路循环 2']);
  const parts = round('t', { 1: '走到门口开门' }), [a, b] = [parts.make(1), parts.make(1)]; parts.make(1, { operation: 'motion_compose', sources: [a.a.path, b.a.path], sourceHashes: { [a.a.path]: a.a.sha256, [b.a.path]: b.a.sha256 } });
  assert.deepEqual(await parts.titles(), ['', '', ''], 'pieces that are put together have no name out of the whole');
  const looked = round('t', { 1: '来个后空翻' }); looked.make(1); looked.make(1, { operation: 'kimodo_review' }); looked.works[1].making = false;
  assert.equal((await looked.titles())[0], '后空翻', 'a job that makes no work does not count');
});

test('a change and another try take the name of their work', async () => {
  const t = round('t', { 1: '来个挥手' }), wave = t.make(1);
  t.words.set(t.make(2).row.run, { words: '请修改 HyperLink 动作 ' + wave.a.ref + ' 的第 3 帧到第 9 帧之前（从 0 数），其余部分保持不变，另存为新版本。我想改的是：手再高一点', thread: 't', round: 2 });
  t.words.set(t.make(3, { state: 'failed' }).row.run, { words: '来个倒立', thread: 't', round: 3 });
  t.words.set(t.make(4).row.run, { words: '请把没做成的「倒立」再做一次。我当时说的是：来个倒立（上次的作业：j3）', thread: 't', round: 4 });
  t.words.set(t.make(5).row.run, { words: '请修改 HyperLink 动作 rlink:' + 'f'.repeat(32) + ':0 的第 3 帧到第 9 帧之前（从 0 数），其余部分保持不变，另存为新版本。我想改的是：头低一点', thread: 't', round: 5 });
  t.words.set(t.make(6).row.run, { words: '请核对 HyperLink 原始动作 ' + wave.a.ref + ' 的源帧 [0, 60)，分析首尾支撑和速度差', thread: 't', round: 6 });
  assert.deepEqual(await t.titles(), ['挥手', '挥手 2', '倒立', '倒立', '', '']);
  const work = await Names.called(t.works, () => null, async () => t.words), at = i => work(t.works[i].row, t.works[i].a);
  assert.deepEqual([at(1).change, at(1).said, at(1).from, at(1).by], ['手再高一点', '手再高一点', { ref: wave.a.ref, name: '挥手' }, 'source'], 'the name is not out of these words, so the page shows them');
  assert.deepEqual([at(3).said, at(3).again], ['来个倒立', 'j3']); assert.equal(at(4).change, '头低一点', 'its work is gone, what was to change is known');
});

test('a stopped submission or a check is not a retry and job IDs belong to a component', () => {
  const original = { run: 'a'.repeat(32), profile: 'sound', jobId: 'j1', thread: 't', state: 'failed', updated: Date.now() };
  function visible(more) {
    const next = { ...original, run: 'b'.repeat(32), jobId: 'j2', state: 'running', ...more };
    const page = HyperLinkShelf.underWay({ rows: new Map([[original.run, original], [next.run, next]]), waiting: [] }, () => true,
      { of: () => ({ makes: row => !row.check }), visible: () => true, work: row => row === next ? { again: 'j1' } : {}, hidden: () => false });
    return !!page.failed?.length;
  }
  assert.ok(visible({ state: 'not_submitted' }));
  assert.ok(visible({ check: true }));
  assert.ok(visible({ profile: 'motion' }));
  assert.equal(visible({}), false);
});

test('a model gets the titles of the page, and nothing that was said in another thread', async () => {
  const t = round('t', { 1: '来个挥手', 2: '再来一个挥手' }), labels = { j3: { name: '挥手', by: 'model' }, j5: { name: '挥手', by: 'model', change: '更高' } };
  t.make(1); t.make(2); t.make(3);
  t.words.set(t.make(1).row.run, { words: '来个挥手', thread: 'other', round: 1, title: '别处' }); t.words.set(t.make(2).row.run, { words: '再来', thread: 'other', round: 2, title: '别处' });
  const shown = await Names.called(t.works, row => labels[row.jobId], async () => t.words), told = await Names.called(t.works, row => labels[row.jobId], async () => t.words, 't');
  const of = (work, i) => work(t.works[i].row, t.works[i].a), titles = work => t.works.map((_, i) => Names.title(of(work, i)));
  assert.deepEqual(titles(shown), ['挥手', '挥手 2', '挥手 3', '挥手', '挥手 2']); assert.deepEqual(titles(told), ['挥手', '挥手 2', '挥手 3', '', '挥手 2'], 'the one that nobody may hear of is counted all the same');
  assert.deepEqual(t.works.map((_, i) => of(shown, i).elsewhere), [undefined, undefined, undefined, '别处', '别处']);
  assert.deepEqual([Names.told(of(told, 1)), Names.told(of(told, 3)), Names.told(of(told, 4))], [{ name: '挥手 2' }, undefined, { name: '挥手 2', change: '更高', elsewhere: true }]);
  assert.ok(!/来个|再来/.test(JSON.stringify(t.works.map((_, i) => of(told, i)))));
  const rows = t.works.map((_, i) => ({ i, work: of(told, i) }));
  assert.deepEqual(Names.exactly('挥手 2', rows, r => r.work).map(r => r.i), [1], 'its own thread comes first'); assert.equal(Names.exactly('挥手 7', rows, r => r.work), rows);
});

test('no two works of a thread have the same title, and long words are kept for the search only', async () => {
  const t = round('t', { 1: 'x' }); for (let i = 0; i < 4; i++) t.make(1);
  assert.deepEqual(await t.titles({ j1: { name: '挥手' }, j2: { name: '挥手' }, j3: { name: '挥手 2' }, j4: { name: '挥手' } }), ['挥手', '挥手 3', '挥手 2', '挥手 4']);
  const files = round('t', { 1: 'Wave', 2: 'Wave', 3: '' });
  files.make(1); files.make(2); files.make(3).a.name = 'Wave 2.png';
  assert.deepEqual(await files.titles(), ['Wave', 'Wave 3', 'Wave 2']);
  const long = round('t', { 1: '背景说明，这个游戏讲的是一个小镇上的邮差。'.repeat(9) + '现在请做一个后空翻落地' }); long.make(1);
  const work = (await Names.called(long.works, () => null, async () => long.words))(long.works[0].row, long.works[0].a);
  assert.ok([...work.said].length <= 160 && work.name === '后空翻落地' && !JSON.stringify(work).includes('现在请做')); assert.ok(Names.findable(work, long.works[0].row, long.works[0].a).join(' ').includes('后空翻落地'));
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
