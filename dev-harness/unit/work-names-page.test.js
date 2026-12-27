'use strict';
// The page side of the names of works (3.5): titles, file names, reasons, the conclusions of the motion engine in both languages,
// the block of work in progress and failures, the name that is changed by pressing it, and the card in the conversation.
const { test, mock } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const { openPage } = require('../lib/page-dom');
const answers = { works: () => ({ ok: true, works: [] }) }, asked = [];
const page = openPage({ api: (url, options) => { const body = options?.body || {}; if (!String(url).startsWith('/api/hyperlink/')) return { ok: true }; asked.push(body); return answers[body.action]?.(body) || { ok: true }; } });
const { document } = page, run = c => c.repeat(32), sha = c => c.repeat(64), png = 'data:image/png;base64,AAAA';
const settle = async () => { for (let i = 0; i < 12; i++) await page.wait(); }, turns = async () => { for (let i = 0; i < 60; i++) await Promise.resolve(); };   // turns: while the clock stands still

test('titles, the line below, and what a file is called', async () => {
  const { workTitle, workNote, workFile, extensionOf } = await page.load('work-names.js');
  assert.deepEqual([{ name: '挥手' }, { name: '挥手', n: 1 }, { name: '挥手', n: 2 }, { name: ' \u202e挥手\n' }, {}, null].map(workTitle), ['挥手', '挥手', '挥手 2', '挥手', '', '']);
  const say = words => '「' + words + '」';
  assert.equal(workNote({ name: '挥手', change: '手更高', said: '再来一个' }, say), '手更高');
  assert.equal(workNote({ name: '挥手', said: '帮我做一个挥手' }, say), '「帮我做一个挥手」');
  assert.equal(workNote({ name: '后空翻', by: 'said', said: '来个后空翻' }, say), '', 'the name already says it');
  assert.equal(workNote(undefined, say), '');
  for (const [name, file, n] of [['挥手', '挥手.glb'], ['挥手', '挥手-2.glb', 2], ['a<b>:"c"/\\|?*d', 'abcd.glb'], ['..挥手. ', '挥手.glb'], ['con', 'con_.glb'], ['COM1', 'COM1_.glb'], ['nul.txt', 'nul.txt_.glb'], ['???', 'Ruyi-x.glb'], ['', 'Ruyi-x.glb']])
    assert.equal(workFile({ name, n }, 'glb', 'Ruyi-x'), file, name);
  assert.equal(workFile({ name: '挥手' }, '../x', 'y'), '挥手');
  assert.deepEqual(['村口.PNG', 'a.b.mp3', 'x', undefined].map(extensionOf), ['PNG', 'mp3', '', '']);
});

test('a reason in plain words, and "try again" only where it can help', async () => {
  const { causeText, canRepeat, againDraft, whyDraft } = await page.load('work-causes.js'), { setLocale, hasTranslation } = await page.load('i18n.js');
  await setLocale('zh-CN');
  const failed = (cause, more) => ({ state: 'failed', cause, jobId: 'j1', ...more });
  assert.equal(causeText(failed({ code: 'gpu_memory', value: 1843, limit: 2560, unit: 'MiB' })), '显存不够：空着 1.8 GB，要用 2.5 GB。关掉别的程序再试');
  assert.equal(causeText(failed({ code: 'quality_rejected', value: 4 })), '试了 4 次，都没过检查');
  assert.equal(causeText(failed(undefined, { reason: 'The voice is not installed.' })), 'The voice is not installed.');
  assert.equal(causeText(failed({ code: 'something_new' })), '没说是为什么');
  assert.deepEqual([{ state: 'unknown' }, { state: 'invalid' }].map(causeText), ['没有问到结果', '文件被改过，或者不见了']);
  const codes = ['gpu_memory', 'gpu_out_of_memory', 'gpu_busy', 'gpu_queue_full', 'cuda_unavailable', 'disk_full', 'quality_rejected', 'worker_not_started', 'worker_never_started', 'worker_stopped', 'prompt_batch_failed', 'prompt_batch_timeout'];
  for (const code of codes) assert.ok(hasTranslation('works.cause.' + code), code);
  assert.deepEqual(codes.filter(code => !canRepeat(failed({ code }))), ['cuda_unavailable', 'prompt_batch_failed']);
  assert.ok(![failed(), failed({ code: 'x' }), { state: 'unknown', cause: { code: 'gpu_busy' } }, { state: 'cancelled' }, null].some(canRepeat));
  assert.equal(againDraft(failed({}, { work: { said: '来个后空翻' } }), '后空翻'), '请把没做成的「后空翻」再做一次。我当时说的是：来个后空翻（上次的作业：j1）');
  assert.match(whyDraft(failed(), '后空翻'), /「后空翻」没有做成（作业 j1）.*先不要重做/);
});

test('every conclusion of the motion engine is told in both languages', async () => {
  const { saying, partName, howMuch, when } = await page.load('hyperlink-sayings.js'), { setLocale } = await page.load('i18n.js');
  const texts = Object.fromEntries(['zh-CN', 'en-US'].map(l => [l, JSON.parse(fs.readFileSync(path.join(__dirname, '../../ruyi-workbench/app/public/locales/' + l + '.json'), 'utf8'))]));
  const codes = Object.keys(texts['zh-CN']).filter(k => /^hl\.says\.[a-z_]+$/.test(k)).map(k => k.slice(8));
  assert.ok(codes.length > 180);
  for (const code of codes) { assert.ok(!/[A-Za-z]{3,}/.test(texts['zh-CN']['hl.says.' + code].replace('Unreal', '')), code); assert.ok(!/[\u4e00-\u9fff]/.test(texts['en-US']['hl.says.' + code]), code); }
  // What the real engine said about its recorded jobs.
  const recorded = Object.values(JSON.parse(fs.readFileSync(path.join(__dirname, '../fixtures/hyperlink-recorded/findings.json'), 'utf8'))).flat();
  await setLocale('zh-CN');
  const own = recorded.filter(f => !['score', 'warning', 'problem'].includes(f.code) && saying(f).own).map(f => f.code);
  assert.deepEqual([...new Set(own)], [], 'codes that nobody has words for');
  assert.deepEqual(saying({ code: 'seam_slide', text: 'The left foot slides.', value: .06, unit: 'm', args: { part: 'left-foot' }, frames: [34, 40] }), { main: '接起来的地方，脚在滑', about: '左脚 · 6 厘米', at: '第 1.1 到 1.4 秒', own: '' });
  assert.equal(saying({ code: 'joint_knee_turn', args: { part: 'right knee' } }).main, '关节弯过了头');
  assert.deepEqual(saying({ code: 'warning', group: 'advice', text: 'Something only the engine knows.' }), { main: '引擎提醒了一处', about: '', at: '', own: 'Something only the engine knows.' });
  assert.equal(saying({ code: 'brand_new', group: 'nobody_knows', text: 'x' }).main, '有一处要看一眼');
  assert.equal(saying({}), null);
  assert.deepEqual(['left-hand', 'rightFoot', 'anna.left foot', 'head', 'the hips', 'rucksack', undefined].map(partName), ['左手', '右脚', '左脚', '头', '胯', '', '']);
  assert.deepEqual([{ value: .031, limit: .02, unit: 'm' }, { value: 1.5, unit: 'm' }, { value: 12.34, unit: 'degrees' }, { value: 3, unit: 'apples' }, { value: NaN, unit: 'm' }].map(howMuch), ['3.1 厘米，最多 2 厘米', '1.5 米', '12 度', '', '']);
  assert.deepEqual([when([30, 30], 30), when([0, 59], 30), when(undefined, 30), when([1, 2], 0)], ['第 1.0 秒', '第 0.0 到 2.0 秒', '', '']);
  await setLocale('en-US');
  assert.equal(saying({ code: 'seam_slide', value: .06, unit: 'm', args: { part: 'left-foot' }, frames: [34, 40] }).about, 'left foot · 6 cm');
  await setLocale('zh-CN');
});

test('the block above the works: in progress by name, a failure in one line, and it follows by itself', async () => {
  const { mountMaking } = await page.load('hyperlink-making.js'), host = page.add('section'), life = new AbortController(), drafts = [], opened = [], selected = [];
  const going = { run: run('a'), jobId: 'j-a', operation: 'kimodo_generate', state: 'running', kind: 'running', progress: .46, work: { name: '握手' } };
  const memory = { run: run('b'), jobId: 'j-b', operation: 'kimodo_generate', state: 'failed', cause: { code: 'gpu_busy' }, work: { name: '后空翻' } }, odd = { run: run('c'), jobId: 'j-c', operation: 'kimodo_generate', state: 'failed', work: { name: '<b>x</b>' } };
  let next = { making: [], failed: [memory] };
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const box = mountMaking(host, { making: [going], failed: [memory, odd], failedMore: 2 }, { signal: life.signal, current: () => true, draft: text => drafts.push(text), record: r => opened.push('record ' + r), openRun: r => opened.push('open ' + r), able: () => true, putAway: true,
      query: async (action, params) => { if (action === 'select') { selected.push(params); return { ok: true }; } return next; } });
    assert.match(box.textContent, /握手做了 46%/); assert.match(box.textContent, /4 个没做成/);
    const [one, two] = box.querySelectorAll('.hl-failed-one');
    assert.match(one.textContent, /后空翻 显卡一直忙.*再试/); assert.match(two.textContent, /<b>x<\/b> 没说是为什么问问原因/);
    assert.equal(box.querySelectorAll('b').length, 0);
    one.querySelector('[data-draft=again]').click(); two.querySelector('[data-draft=why]').click();
    assert.match(drafts[0], /再做一次.*j-b/); assert.match(drafts[1], /先不要重做/);
    two.querySelector('.hl-seen').click(); await turns();
    assert.deepEqual(selected, [{ track: 'library', run: odd.run, putAway: true }]); assert.equal(box.querySelectorAll('.hl-failed-one').length, 1);
    mock.timers.tick(4000); await turns();
    assert.match(box.textContent, /握手做好了/);
    box.querySelector(`[data-run="${going.run}"] button`).click();
    assert.deepEqual(opened, ['open ' + going.run]);
    life.abort();
    const none = page.add('section'); assert.equal(mountMaking(none, { making: [], failed: [] }, {}), null); assert.equal(none.childElementCount, 0);
    const shut = mountMaking(page.add('section'), { failed: [memory] }, { signal: AbortSignal.abort(), current: () => true, draft() {}, able: () => false });
    assert.equal(shut.querySelectorAll('[data-draft]').length, 0, 'where nothing can be made nothing is offered');
  } finally { mock.timers.reset(); }
});

test('the name is changed by pressing it', async () => {
  const { nameLine, aboutLine } = await page.load('hyperlink-rename.js'), sent = [], changed = [], said = [];
  const item = { ref: 'rlink:' + run('a') + ':0', run: run('a'), digest: sha('d'), type: 'motion.clip', catalog: { revision: 3 }, work: { name: '挥手', n: 2, change: '更高', from: { ref: 'rlink:' + run('b') + ':0', name: '挥手' } } };
  let fails = null;
  const ctx = { renames: true, current: () => true, signal: new AbortController().signal, say: text => said.push(text), changed: i => changed.push(i.work.name),
    query: async (action, params) => { sent.push([action, params]); if (action === 'select' && fails) throw Object.assign(new Error('x'), { detail: { code: fails } }); return action === 'select' ? { catalog: { revision: 4 }, work: { name: params.work.name, by: 'user' } } : { items: [{ ...item, catalog: { revision: 9 }, work: { name: '招手', by: 'user' } }] }; } };
  const line = page.add('div'); line.append(nameLine(item, () => '候选 1', ctx, 'A · '));
  const press = () => line.querySelector('button'), field = () => line.querySelector('input'), key = (name, more) => { field().onkeydown({ key: name, preventDefault() {}, stopPropagation() {}, ...more }); };
  assert.equal(line.textContent, 'A · 挥手 2');
  press().click(); assert.equal(field().value, '挥手'); key('Escape'); assert.equal(press().textContent, '挥手 2'); assert.equal(sent.length, 0);
  press().click(); field().value = '招手'; key('Enter', { isComposing: true }); assert.equal(sent.length, 0, 'an input method takes Enter for itself');
  key('Enter'); await settle();
  assert.deepEqual(sent[0][1], { track: 'library', ref: item.ref, run: item.run, digest: item.digest, expectedRevision: 3, work: { name: '招手' } });
  assert.equal(press().textContent, '招手'); assert.equal(item.catalog.revision, 4); assert.deepEqual(changed, ['招手']); assert.match(said.at(-1), /招手/);
  press().click(); field().onblur(); await settle(); assert.equal(sent.length, 2, 'the same name is no change');
  fails = 'rlink.conflict'; press().click(); field().value = '再见'; key('Enter'); await settle();
  assert.equal(press().textContent, '招手'); assert.equal(item.catalog.revision, 9); assert.match(said.at(-1), /刚被改过/);
  fails = 'rlink.conflict'; const tune = { ...item, type: 'audio.clip', profile: 'generated' }, other = page.add('div'); other.append(nameLine(tune, () => 'x', ctx));
  other.querySelector('button').click(); other.querySelector('input').value = '铃声'; other.querySelector('input').onkeydown({ key: 'Enter', preventDefault() {} }); await settle();
  assert.equal(sent.at(-1)[1].profile, 'generated', 'after a conflict a sound is looked for among the sounds');
  const plain = page.add('div'); plain.append(nameLine({ ...item }, () => 'x', { ...ctx, renames: false })); assert.equal(plain.querySelector('button'), null);
  const from = []; const about = aboutLine({ work: { name: '挥手', change: '更高', from: { ref: 'r', name: '走路', n: 2 } } }, ref => from.push(ref));
  assert.match(about.textContent, /更高从「走路 2」改来/); about.querySelector('button').click(); assert.deepEqual(from, ['r']);
  assert.equal(aboutLine({}, () => {}), null);
});

test('the card in the conversation: the name of now, the state of now, the kept picture, and "try again"', async () => {
  const { worksList } = await page.load('turn-works.js'), written = [];
  answers.works = body => ({ ok: true, works: body.runs.map((r, i) => i ? { run: r, jobId: 'j', profile: 'motion', state: 'failed', cause: { code: 'gpu_busy' }, work: { name: '后空翻' } }
    : { run: r, profile: 'motion', state: 'done', work: { name: '挥手', n: 2, change: '手更高' }, main: { ref: 'rlink:' + r + ':0', sha256: sha('e'), type: 'motion.clip', kind: 'model' }, cover: { face: body.face, style: body.style, image: png } }) });
  const works = [{ run: run('e'), component: 'motion', title: 'kimodo_generate', state: 'running' }, { run: run('f'), component: 'motion', title: 'kimodo_generate', state: 'failed' }];
  asked.length = 0; globalThis.IntersectionObserver = class { constructor(fn) { this.fn = fn; } observe() { setTimeout(() => this.fn([{ isIntersecting: true }]), 0); } disconnect() {} };
  const list = worksList(works, { thread: () => ({ id: 'sess_1', cwd: 'C:\\x', draft: text => { written.push(text); return { focus() {} }; } }) }); page.add('div').append(list);
  assert.match(list.textContent, /动作 · 动作生成/, 'before the answer it is called by its kind');
  await settle();
  assert.deepEqual(asked.map(a => [a.action, a.sessionId, a.runs]), [['works', 'sess_1', works.map(w => w.run)]]);
  const [first, second] = list.children;
  assert.equal(first.querySelector('.turn-work-name').textContent, '挥手 2'); assert.equal(first.querySelector('.turn-work-note').textContent, '手更高'); assert.equal(first.dataset.state, 'done');
  assert.equal(first.querySelector('img').getAttribute('src') || first.querySelector('img').src, png);
  assert.match(second.textContent, /后空翻显卡一直忙/); second.querySelector('.turn-work-again').click(); assert.match(written[0], /「后空翻」再做一次/);
  const again = worksList(works, { thread: () => ({ id: 'sess_1' }) }); assert.equal(again.children[0].querySelector('.turn-work-name').textContent, '挥手 2', 'drawn anew it is there at once');
  assert.equal(again.querySelector('.turn-work-again'), null, 'without a message box there is nothing to write into');
  // The person changes the name in the window that lies above the conversation.
  const { nameLine } = await page.load('hyperlink-rename.js'), item = { ref: 'rlink:' + run('e') + ':0', run: run('e'), digest: sha('d'), type: 'motion.clip', catalog: { revision: 0 }, work: { name: '挥手', n: 2 } };
  const line = page.add('div'); line.append(nameLine(item, () => 'x', { renames: true, current: () => true, signal: new AbortController().signal, query: async action => action === 'select' ? { catalog: { revision: 1 }, work: { name: '招手' } } : { items: [{ ...item, work: { name: '招手' } }] } }));
  line.querySelector('button').click(); line.querySelector('input').value = '招手'; line.querySelector('input').onkeydown({ key: 'Enter', preventDefault() {} }); await settle();
  assert.equal(list.children[0].querySelector('.turn-work-name').textContent, '招手', 'the card below follows'); assert.equal(list.children[1].querySelector('.turn-work-name').textContent, '后空翻');
  answers.works = () => ({ ok: true, works: [{ run: run('9'), profile: 'motion', state: 'done', work: { name: 'x' }, cover: { image: 'javascript:alert(1)' } }, { run: 'other' }] });
  const strange = worksList([{ run: run('9'), component: 'motion', state: 'done' }], { thread: () => ({ id: 's' }) }); page.add('div').append(strange); await settle();
  assert.equal(strange.querySelector('img'), null);
});
