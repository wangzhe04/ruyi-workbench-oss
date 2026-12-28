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
  assert.equal(workNote({ said: '走、跑' }, say), '「走、跑」');
  assert.equal(workNote({ name: '挥手', by: 'source', said: '慢点' }, say), '「慢点」');
  for (const [name, file, n] of [['挥手', '挥手.glb'], ['挥手', '挥手-2.glb', 2], ['a<b>:"c"/\\|?*d', 'abcd.glb'], ['..挥手. ', '挥手.glb'], ['con', 'con_.glb'], ['COM1', 'COM1_.glb'], ['nul.txt', 'nul_.txt.glb'], ['???', 'Ruyi-x.glb'], ['', 'Ruyi-x.glb']])
    assert.equal(workFile({ name, n }, 'glb', 'Ruyi-x'), file, name);
  assert.equal(workFile({ name: '挥手' }, '../x', 'y'), '挥手');
  assert.equal(workFile({ name: 'CON.take' }, 'glb', 'x'), 'CON_.take.glb');
  // Emoji that are made of two stay one picture, and none is cut in half.
  assert.equal(workTitle({ name: '🏃‍♀️戊戊', n: 2 }), '🏃‍♀️戊戊 2'); assert.equal(workFile({ name: '🏃‍♀️戊戊' }, 'glb', 'x'), '🏃‍♀️戊戊.glb'); assert.equal(workTitle({ name: '👨🏽‍🚀 a\u200db \u200d' }), '👨🏽‍🚀 a b');
  assert.ok(!/[\ud800-\udbff](?![\udc00-\udfff])|\u200d$/.test(workTitle({ name: 'x' + '🏃‍♀️'.repeat(40) }))); assert.equal([...workTitle({ name: '🏃'.repeat(60) })].length, 48);
  assert.deepEqual(['村口.PNG', 'a.b.mp3', 'x', undefined].map(extensionOf), ['PNG', 'mp3', '', '']);
});

test('a reason in plain words, and "try again" only where it can help', async () => {
  const { causeText, canRepeat, againDraft, whyDraft } = await page.load('work-causes.js'), { setLocale, hasTranslation } = await page.load('i18n.js');
  await setLocale('zh-CN');
  const failed = (cause, more) => ({ state: 'failed', cause, jobId: 'j1', ...more });
  assert.equal(causeText(failed({ code: 'gpu_memory', value: 1843, limit: 2560, unit: 'MiB' })), '显存不够：空着 1.8 GB，要用 2.5 GB。关掉别的程序再试');
  assert.equal(causeText(failed({ code: 'quality_rejected', value: 4 })), '试了 4 次，都没过检查');
  assert.equal(causeText(failed(undefined, { reason: 'The voice is not installed.' })), 'The voice is not installed.');
  for (const cause of [undefined, { code: 'something_new' }, { code: 'job_failed' }]) assert.equal(causeText(failed(cause)), '原因这里认不出来', 'nobody says that it gave no reason');
  assert.deepEqual([{ state: 'unknown' }, { state: 'invalid', cause: { code: 'artifact_changed' } }].map(causeText), ['没有问到结果', '文件被改过，或者不见了']);
  const codes = ['gpu_memory', 'gpu_out_of_memory', 'gpu_busy', 'gpu_queue_full', 'cuda_unavailable', 'disk_full', 'quality_rejected', 'worker_not_started', 'worker_never_started', 'worker_stopped', 'prompt_batch_failed', 'prompt_batch_timeout', 'gpu_queue_busy', 'gpu_memory_unknown', 'artifact_changed', 'job_failed'];
  for (const code of codes) assert.ok(hasTranslation('works.cause.' + code), code);
  assert.deepEqual(codes.filter(code => !canRepeat(failed({ code }))), ['cuda_unavailable', 'prompt_batch_failed', 'prompt_batch_timeout', 'gpu_memory_unknown', 'artifact_changed', 'job_failed']);
  assert.ok(![failed(), failed({ code: 'x' }), { state: 'unknown', cause: { code: 'gpu_busy' } }, { state: 'cancelled' }, null].some(canRepeat));
  assert.equal(againDraft(failed({}, { work: { said: '来个后空翻' } }), '后空翻'), '请把没做成的「后空翻」再做一次。我当时说的是：来个后空翻（上次的作业：j1）');
  assert.match(whyDraft(failed(), '后空翻'), /「后空翻」没有做成（作业 j1）.*先不要重做/);
});

test('an invalid report alone does not establish a file change', async () => {
  const { causeText } = await page.load('work-causes.js'), { workState } = await page.load('turn-works.js'), { setLocale } = await page.load('i18n.js');
  const row = { state: 'invalid' };
  for (const [locale, neutral] of [['en-US', 'Could not verify the result'], ['zh-CN', '无法核实结果']]) {
    await setLocale(locale);
    assert.deepEqual([causeText(row), workState(row)], [neutral, neutral]);
  }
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
  const stopped = { ...going, run: run('d'), work: { name: '转身' } };
  let next = { making: [], failed: [memory], items: [{ run: going.run, profile: { averageSpeedMetresPerSecond: 1 }, work: { name: '握手' } }] };
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const box = mountMaking(host, { making: [going, stopped], failed: [memory, odd], failedMore: 2 }, { signal: life.signal, current: () => true, draft: text => drafts.push(text), record: r => opened.push('record ' + r), openRun: r => opened.push('open ' + r), able: () => true, putAway: true,
      query: async (action, params) => { if (action === 'select') { selected.push(params); return { ok: true }; } return next; } });
    assert.match(box.textContent, /握手做了 46%/); assert.match(box.querySelector('.hl-failed').textContent, /4 件没做成/);
    const toggle = box.querySelector('.hl-making-toggle');
    assert.equal(toggle.textContent, '2 件在做 · 4 件没做成');
    assert.equal(toggle.getAttribute('aria-expanded'), 'false');
    toggle.click();
    const [one, two] = box.querySelectorAll('.hl-failed-one');
    assert.match(one.textContent, /后空翻 显卡一直忙.*再试/); assert.match(two.textContent, /<b>x<\/b> 原因这里认不出来问问原因/);
    assert.equal(box.querySelectorAll('b').length, 0);
    one.querySelector('[data-draft=again]').click(); two.querySelector('[data-draft=why]').click();
    assert.match(drafts[0], /再做一次.*j-b/); assert.match(drafts[1], /先不要重做/);
    two.querySelector('.hl-seen').click(); await turns();
    assert.deepEqual(selected, [{ track: 'library', run: odd.run, putAway: true }]); assert.equal(box.querySelectorAll('.hl-failed-one').length, 1);
    mock.timers.tick(4000); await turns();
    assert.match(box.textContent, /握手做好了/);
    assert.equal(toggle.textContent, '1 件没做成 · 1 件已完成');
    assert.equal(toggle.getAttribute('aria-expanded'), 'true');
    assert.doesNotMatch(box.textContent, /转身做好了/, 'a stopped job can leave the queue without a result');
    box.querySelector(`[data-run="${going.run}"] button`).click();
    assert.deepEqual(opened, ['open ' + going.run]);
    life.abort();
    const none = page.add('section'); assert.equal(mountMaking(none, { making: [], failed: [] }, {}), null); assert.equal(none.childElementCount, 0);
    const shut = mountMaking(page.add('section'), { failed: [memory] }, { signal: AbortSignal.abort(), current: () => true, draft() {}, able: () => false });
    assert.equal(shut.querySelectorAll('[data-draft]').length, 0, 'where nothing can be made nothing is offered');
  } finally { mock.timers.reset(); }
});

test('the first work shows new progress even when the unfinished count stays the same', async t => {
  const { mountProject } = await page.load('hyperlink-project.js'), body = page.add('div');
  await page.load('hyperlink-motion.js');
  const job = { run: run('2'), profile: 'motion', state: 'running', progress: .2 };
  answers.library = () => ({ ok: true, items: [], total: 0, unfinished: { running: 1, waiting: 0 }, making: [job] });
  t.after(() => { delete answers.library; });
  t.mock.timers.enable({ apis: ['setTimeout'] });
  mountProject({ sessionId: 'progress', thread: {}, backdrop: body, body, foot: page.add('div'), onClose: close => t.after(close) });
  await turns();
  assert.match(body.textContent, /20%/);
  job.progress = .87;
  t.mock.timers.tick(4000); await turns();
  assert.match(body.textContent, /87%/);
  assert.equal(asked.filter(a => a.sessionId === 'progress' && a.action === 'library').length, 2);
  const clip = { run: job.run, ref: 'rlink:' + job.run + ':0', sha256: sha('c'), type: 'motion.clip', role: 'master', state: 'done', frames: 60, fps: 30, joints: 22, work: { name: 'Jump' } };
  answers.library = () => ({ ok: true, items: [clip], total: 1 });
  t.mock.timers.tick(4000); await turns(); await turns();
  assert.doesNotMatch(body.textContent, /87%/);
  assert.equal(asked.findLast(a => a.action === 'library').limit, 20, 'the first result requests a full page');
  assert.match(body.querySelector('.hl-entry').textContent, /Jump/);
});

test('an empty search quotes the words, and a range still uses the filter message', async t => {
  const { mountProject } = await page.load('hyperlink-project.js'), { setLocale } = await page.load('i18n.js');
  await page.load('hyperlink-motion.js');
  answers.library = () => ({ ok: true, items: [], total: 0 });
  t.after(() => { delete answers.library; return setLocale('zh-CN'); });
  for (const [locale, message, clear, folder] of [
    ['en-US', 'No results for “<jump>”', 'Clear', 'Thread folder · Clips'],
    ['zh-CN', '没找到“<jump>”', '清掉', '线程文件夹 · Clips']
  ]) {
    await setLocale(locale);
    const body = page.add('div'), foot = page.add('div'), find = selector => body.querySelector(selector);
    const frame = { sessionId: 'words', thread: { cwd: 'C:\\Clips' }, backdrop: body, body, foot, onClose: close => { frame.close = close; t.after(close); } };
    mountProject(frame);
    await turns();
    assert.equal(foot.querySelector('.hl-folder').textContent, folder);
    find('.hl-search input').value = ' <jump> ';
    find('.hl-search').onsubmit({ preventDefault() {} });
    await turns();
    assert.equal(find('.hl-empty h4').textContent, message);
    assert.equal(find('.hl-empty button').textContent, clear);
    assert.equal(find('.hl-search').querySelectorAll('button')[2].textContent, clear);
    find('.hl-advanced input[type=number]').value = '10';
    find('.hl-search').onsubmit({ preventDefault() {} });
    await turns();
    assert.equal(find('.hl-empty h4').textContent, locale==='en-US'?'No clips match these filters':'没有符合当前筛选条件的动作');
    assert.equal(find('.hl-empty button').textContent, locale==='en-US'?'Clear filters':'清空筛选');
  }
});

test('partial results from both progress lookups can be opened and are labelled partial', async t => {
  const { mountMaking } = await page.load('hyperlink-making.js'), { t: text } = await page.load('i18n.js'), opened = [];
  const jobs = ['1','2'].map(c => ({ run: run(c), state: 'partial', work: { name: 'Wave' } }));
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const box = mountMaking(page.add('div'), { making: jobs.map(({ run }) => ({ run, state: 'running' })) }, {
    current: () => true, signal: new AbortController().signal, openRun: run => opened.push(run),
    query: async action => action === 'library' ? { items: [jobs[0]] } : { works: [{ ...jobs[1], main: { ref: 'rlink:' + jobs[1].run + ':0' } }] }
  });
  t.mock.timers.tick(4000); await turns();
  for (const button of box.querySelectorAll('button')) button.click();
  assert.deepEqual(opened, jobs.map(job => job.run));
  assert.deepEqual([...box.querySelectorAll('[role=status]')].map(n => n.textContent), jobs.map(() => text('works.state.partial')));
});

test('a finished voice job opens its file from either library or works results', async t => {
  const { mountMaking } = await page.load('hyperlink-making.js'), host = page.add('div'), opened = [];
  const profile = 'my-voice', jobs = ['3','4'].map(c => ({ run: run(c), profile, ref: 'rlink:' + run(c) + ':1' }));
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const box = mountMaking(host, { making: jobs.map(({ run }) => ({ run, profile })) }, {
    current: () => true, signal: new AbortController().signal, openRun: r => opened.push(['motion', r]), openFile: (...args) => opened.push(args),
    query: async action => action === 'library' ? { items: [jobs[0]] } : { works: [{ run: jobs[1].run, profile, main: { ref: jobs[1].ref } }] }
  });
  t.mock.timers.tick(4000); await turns();
  for (const button of box.querySelectorAll('button')) button.click();
  assert.deepEqual(opened, jobs.map(job => [profile, job.ref, job.run]));
});

test('the name is changed by pressing it', async () => {
  const { nameLine, aboutLine } = await page.load('hyperlink-rename.js'), sent = [], changed = [], said = [];
  const item = { ref: 'rlink:' + run('a') + ':0', run: run('a'), digest: sha('d'), type: 'motion.clip', catalog: { revision: 3 }, work: { name: '挥手', n: 2, change: '更高', from: { ref: 'rlink:' + run('b') + ':0', name: '挥手' } } };
  let fails = null;
  const ctx = { renames: true, current: () => true, signal: new AbortController().signal, say: text => said.push(text), changed: i => changed.push(i.work.name),
    query: async (action, params) => { sent.push([action, params]); if (action === 'select' && fails) throw Object.assign(new Error('x'), { detail: { code: fails } }); return action === 'select' ? { catalog: { revision: 4 }, work: { name: params.work.name, by: 'user' } } : { items: [{ ...item, catalog: { revision: fails ? 9 : 4 }, work: { name: '招手', by: 'user' } }] }; } };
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

test('a new name is kept when the person goes straight on to the next work', async () => {
  const { nameLine } = await page.load('hyperlink-rename.js'), pane = new AbortController(), changed = [], said = [], named = [], signals = [];
  const item = { ref: 'rlink:' + run('a') + ':0', run: run('a'), digest: sha('d'), type: 'motion.clip', catalog: { revision: 3 }, work: { name: '乙乙', n: 2, change: '更高' } };
  let answer = null; const held = new Promise(done => { answer = done; }), hear = event => named.push(event.detail.work.name);
  globalThis.addEventListener('ruyi:work-named', hear);
  const ctx = { renames: true, current: () => true, signal: pane.signal, say: text => said.push(text), changed: i => changed.push(i.work), query: async (action, params, signal) => { signals.push(signal); if (action !== 'select') throw new Error('gone'); await held; return { catalog: { revision: 4 }, work: { name: params.work.name, change: '更高', by: 'user' } }; } };
  const line = page.add('div'); line.append(nameLine(item, () => 'x', ctx));
  line.querySelector('button').click(); line.querySelector('input').value = '甲甲'; line.querySelector('input').onblur(); pane.abort(); answer(); await settle();
  globalThis.removeEventListener('ruyi:work-named', hear);
  assert.ok(signals.every(signal => !signal?.aborted), 'the save does not end with the open work');
  assert.deepEqual([changed, named, item.catalog.revision], [[{ name: '甲甲', change: '更高', by: 'user' }], ['甲甲'], 4], 'the list hears of it, without the number of the old name'); assert.match(said.at(-1), /甲甲/);
  // The open work follows when its number moves.
  const open = { ...item, ref: 'rlink:' + run('b') + ':0', work: { name: '挥手', n: 2 } }, other = page.add('div'); other.append(nameLine(open, () => 'x', { ...ctx, signal: new AbortController().signal }));
  globalThis.dispatchEvent(new CustomEvent('ruyi:work-named', { detail: { run: open.run, ref: open.ref, work: { name: '挥手' } } }));
  assert.equal(other.textContent, '挥手');
});

test('a late refresh cannot put a number back after another rename', async () => {
  const { renewal } = await page.load('hyperlink-rename.js');
  const row = { ref: 'entry', catalog: { revision: 1 }, work: { name: 'Wave', n: 3 } }, entry = page.add('div'), pending = [];
  const renew = renewal({ list: [row], entryOf: () => entry, words: () => page.add('div'), ask: () => new Promise(resolve => pending.push(resolve)) });
  const first = renew({ ref: 'a' }), last = renew({ ref: 'b' });
  pending[1]({ items: [{ ...row, work: { name: 'Wave' } }] }); await last;
  pending[0]({ items: [{ ...row, work: { name: 'Wave', n: 2 } }] }); await first;
  assert.deepEqual(row.work, { name: 'Wave' });
});

test('typing a name does not accept a concurrent revision', async () => {
  const { nameLine } = await page.load('hyperlink-rename.js'), requests = [];
  const item = { run: run('f'), ref: 'rlink:' + run('f') + ':0', digest: sha('c'), catalog: { revision: 1 }, work: { name: 'First' } };
  const ctx = { renames: true, current: () => true, signal: new AbortController().signal, query: async (action, body) => {
    if (action === 'select') { requests.push(body); throw Object.assign(Error(), { detail: { code: 'rlink.conflict' } }); }
    return { items: [item] };
  } };
  const line = nameLine(item, () => '', ctx);
  line.querySelector('button').click();
  const field = line.querySelector('input');
  field.value = 'Third';
  item.catalog = { revision: 2 }; item.work = { name: 'Second' };
  field.onblur(); await turns();
  assert.equal(requests[0].expectedRevision, 1);
  assert.equal(line.textContent, 'Second');
});

test('saving pending tags after a rename uses the revision of the new name', async t => {
  const { nameLine } = await page.load('hyperlink-rename.js'), { mountCatalog } = await page.load('hyperlink-catalog.js');
  const host = page.add('div'), life = new AbortController(), revisions = [];
  t.after(() => life.abort());
  let saved = { category: 'Moves', tags: ['Intro'], favorite: true, revision: 0 };
  const item = { run: run('8'), ref: 'rlink:' + run('8') + ':0', digest: sha('c'), sha256: sha('a'), type: 'motion.clip', role: 'master', frames: 5, fps: 30, joints: 4, state: 'done', catalog: saved };
  const ctx = { signal: life.signal, sessionId: 'rename', current: () => true, renames: true, editAllowed: true, catalogChanged() {},
    query: async (action, args) => {
      if (action === 'library') return { items: [{ ...item, catalog: saved, work: { name: 'Wave' } }] };
      revisions.push(args.expectedRevision);
      if (args.expectedRevision !== saved.revision) throw Error('{"error":{"code":"rlink.conflict"}}');
      saved = { ...saved, tags: [...saved.tags], ...args.catalog, revision: saved.revision + 1 };
      return { ...args, scope: 'catalog_only', catalog: saved };
    } };
  const line = nameLine(item, () => 'Clip', ctx);
  host.append(line); mountCatalog(host, item, ctx);
  const form = host.querySelector('form'), tags = form.querySelector('[name=tags]');
  tags.value = 'Intro, Dance'; form.oninput();
  line.querySelector('button').click(); line.querySelector('input').value = 'Wave'; line.querySelector('input').onblur(); await turns();
  assert.equal(tags.value, 'Intro, Dance');
  await form.onsubmit({ preventDefault() {} });
  assert.deepEqual(revisions, [0, 1]);
  assert.deepEqual(saved, { category: 'Moves', tags: ['Intro', 'Dance'], favorite: true, revision: 2 });
  assert.equal(tags.disabled, false);
});

test('a rename conflict refreshes pristine labels and keeps dirty edits at their original revision', async () => {
  const { nameLine } = await page.load('hyperlink-rename.js'), { mountCatalog } = await page.load('hyperlink-catalog.js');
  for (const dirty of [false, true]) {
    const host = page.add('div'), life = new AbortController(), catalog = { category: '', tags: [], favorite: false, revision: 0 };
    const item = { run: run('5'), ref: 'rlink:' + run('5') + ':0', digest: sha('c'), sha256: sha('a'), type: 'motion.clip', role: 'master', frames: 5, fps: 30, joints: 4, state: 'done', catalog };
    let saved = { ...catalog, revision: 1, tags: ['Approved'] };
    const ctx = { signal: life.signal, current: () => true, renames: true, editAllowed: true, catalogChanged() {},
      query: async (action, args) => {
        if (action === 'library') return { items: [{ ...item, catalog: saved }] };
        if (args.expectedRevision !== saved.revision) throw Object.assign(Error('{"error":{"code":"rlink.conflict"}}'), { status: 409 });
        saved = { ...args.catalog, revision: saved.revision + 1 };
        return { ...args, scope: 'catalog_only', catalog: saved };
      } };
    const line = nameLine(item, () => 'Clip', ctx);
    host.append(line); mountCatalog(host, item, ctx);
    const form = host.querySelector('form'), [category, tags, favorite] = form.querySelectorAll('input');
    if (dirty) { category.value = 'Dance'; form.oninput(); }
    line.querySelector('button').click(); line.querySelector('input').value = 'Wave'; line.querySelector('input').onblur(); await turns();
    assert.equal(item.catalog.revision, 1);
    favorite.checked = true; form.oninput(); await form.onsubmit({ preventDefault() {} });
    assert.deepEqual(saved.tags, ['Approved']);
    assert.equal(saved.favorite, !dirty);
    if (dirty) {
      assert.equal(category.value, 'Dance');
      assert.equal(host.querySelector('[role=alert]').textContent, (await page.load('i18n.js')).t('hl.catalogConflict'));
      host.querySelector('[role=status] button').click(); await turns();
      assert.deepEqual([category.value, tags.value, favorite.checked, category.disabled], ['Dance', 'Approved', true, false]);
      await form.onsubmit({ preventDefault() {} });
      assert.deepEqual(saved, { category: 'Dance', tags: ['Approved'], favorite: true, revision: 2 });
    }
    else assert.equal(tags.value, 'Approved');
    life.abort();
  }
});

test('the line of labels does not repeat the title, and another conversation is named', async () => {
  const { catalogLine } = await page.load('hyperlink-catalog.js'), { clipTitle } = await page.load('hyperlink-evidence.js'), { entryNote, aboutLine } = await page.load('hyperlink-rename.js');
  const line = (card, title) => { const entry = page.add('div'); catalogLine(entry, { category: '', tags: [], favorite: false, revision: 1, ...card }, title); return entry.textContent; };
  assert.deepEqual([line({ category: '战斗', tags: ['老板选的'] }), line({ category: '战斗', tags: ['老板选的', '重'] }, '老板选的'), line({ tags: ['老板选的'] }, '老板选的'), line({ tags: ['重'] })], ['战斗 · #老板选的', '战斗 · #重', '', '#重']);
  const nameless = { operation: 'kimodo_generate', candidate: 1, work: { said: '一个挥手、一个鞠躬和一个跑步' } };
  assert.deepEqual([clipTitle(nameless), clipTitle({ ...nameless, candidate: 2 }), clipTitle({ ...nameless, catalog: { tags: ['重'] } }), clipTitle({ ...nameless, work: { name: '挥手', n: 3 } }), clipTitle({ ...nameless, work: undefined })], ['动作生成', '动作生成 · 候选 2', '重 · 候选 1', '挥手 3', '候选 1']);
  assert.equal(entryNote({ name: '挥手', change: '更高', elsewhere: '边做边改' }), '在「边做边改」里做的 · 更高'); assert.equal(entryNote({ name: '挥手', change: '更高' }), '更高'); assert.equal(entryNote(undefined), '');
  assert.match(aboutLine({ work: { name: '挥手', elsewhere: '边做边改' } }).textContent, /在「边做边改」里做的/);
});

globalThis.IntersectionObserver = class { constructor(fn) { this.fn = fn; } observe() { setTimeout(() => this.fn([{ isIntersecting: true }]), 0); } disconnect() {} };

test('conversation progress and a job-specific stop draft only for a cancellable job', async () => {
  const { worksList } = await page.load('turn-works.js'), written = [];
  const jobs = ['8','9'].map(c => ({ run:run(c), component:'motion', state:'running' }));
  answers.works = () => ({ ok:true,works:jobs.map((job,i) => ({ ...job,progress:.46,jobId:'task-'+i,canStop:i===0 })) });
  document.documentElement.dataset.look = 'next';
  try {
    const list = worksList(jobs,{ thread:() => ({ id:'progress',draft:text => { written.push(text); } }) });
    page.add('div').append(list);
    await settle();
    assert.match(list.firstChild.textContent,/46%/);
    assert.equal(list.firstChild.querySelectorAll('button').length,2);
    assert.equal(list.lastElementChild.querySelectorAll('button').length,1);
    list.firstChild.querySelector('button').click();
    assert.match(written[0],/task-0/);
  } finally { delete document.documentElement.dataset.look; }
});

test('the card in the conversation: the name of now, the state of now, the kept picture, and "try again"', async () => {
  const { worksList } = await page.load('turn-works.js'), written = [];
  answers.works = body => ({ ok: true, works: body.runs.map((r, i) => i ? { run: r, jobId: 'j', profile: 'motion', state: 'failed', cause: { code: 'gpu_busy' }, work: { name: '后空翻' } }
    : { run: r, profile: 'motion', state: 'done', work: { name: '挥手', n: 2, change: '手更高' }, main: { ref: 'rlink:' + r + ':0', sha256: sha('e'), type: 'motion.clip', kind: 'model' }, cover: { face: body.face, style: body.style, image: png } }) });
  const works = [{ run: run('e'), component: 'motion', title: 'kimodo_generate', state: 'running' }, { run: run('f'), component: 'motion', title: 'kimodo_generate', state: 'failed' }];
  asked.length = 0;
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
  const line = page.add('div'); line.append(nameLine(item, () => 'x', { sessionId: 'sess_1', renames: true, current: () => true, signal: new AbortController().signal, query: async action => action === 'select' ? { catalog: { revision: 1 }, work: { name: '招手' } } : { items: [{ ...item, work: { name: '招手' } }] } }));
  line.querySelector('button').click(); line.querySelector('input').value = '招手'; line.querySelector('input').onkeydown({ key: 'Enter', preventDefault() {} }); await settle();
  assert.equal(list.children[0].querySelector('.turn-work-name').textContent, '招手', 'the card below follows'); assert.equal(list.children[1].querySelector('.turn-work-name').textContent, '后空翻');
  answers.works = () => ({ ok: true, works: [{ run: run('9'), profile: 'motion', state: 'done', work: { name: 'x' }, cover: { image: 'javascript:alert(1)' } }, { run: 'other' }] });
  const strange = worksList([{ run: run('9'), component: 'motion', state: 'done' }], { thread: () => ({ id: 's' }) }); page.add('div').append(strange); await settle();
  assert.equal(strange.querySelector('img'), null);
});

for (const cached of [false, true]) test('a delayed card lookup preserves a rename with ' + (cached ? 'a cached result' : 'no cached result'), async t => {
  const { worksList } = await page.load('turn-works.js'), sessionId = 'delayed-' + cached, job = { run: run('c'), component: 'motion', state: 'done' };
  const ref = 'rlink:' + job.run + ':0', live = { ...job, main: { ref }, work: { name: 'Wave' } };
  const show = (extra = []) => {
    const list = worksList([job, ...extra], { thread: () => ({ id: sessionId }) });
    page.add('div').append(list);
    return list;
  };
  const original = answers.works;
  t.after(() => { answers.works = original; });
  answers.works = () => ({ works: [live] });
  const first = cached && show();
  if (first) await settle();
  let release;
  answers.works = () => new Promise(resolve => { release = resolve; });
  const pending = show([{ ...job, run: run('d') }]); await settle();
  const rename = (ref, name) => globalThis.dispatchEvent(new CustomEvent('ruyi:work-named', { detail: { sessionId, run: job.run, ref, work: { name } } }));
  rename(ref, 'Bow');
  rename('rlink:' + job.run + ':1', 'Other');
  if (first) assert.equal(first.querySelector('.turn-work-name').textContent, 'Bow');
  release({ works: [{ ...live, state: 'partial' }] }); await settle();
  for (const list of [pending, show()]) {
    assert.equal(list.firstChild.dataset.state, 'partial');
    assert.equal(list.querySelector('.turn-work-name').textContent, 'Bow');
  }
  await settle();
});

test('a fresh delivery overrides cached progress and rechecks it within the same thread', async () => {
  const { worksList } = await page.load('turn-works.js'), job = { run: run('6'), component: 'motion', state: 'running' };
  const show = (id, now, state) => {
    const list = worksList([{ ...job, state }], { now, thread: () => ({ id }) });
    page.add('div').append(list);
    return list;
  };
  let state = 'running';
  answers.works = () => ({ works: [{ ...job, state, work: { name: 'Jump' } }] });
  asked.length = 0;
  const first = show('one', false, state); await settle();
  assert.match(first.textContent, /Jump/);
  state = 'done';
  const fresh = show('one', true, state);
  assert.equal(fresh.firstChild.dataset.state, 'done');
  await settle();
  assert.equal(fresh.firstChild.dataset.state, 'done');
  assert.deepEqual(asked.map(a => a.sessionId), ['one', 'one']);
  const other = show('two', false, 'running');
  assert.doesNotMatch(other.textContent, /Jump/);
  await settle();
  assert.deepEqual(asked.map(a => a.sessionId), ['one', 'one', 'two']);
  const pending = show('three', true, 'running'); await settle();
  assert.equal(pending.firstChild.dataset.state, 'done', 'a later lookup can finish a pending delivery');
  state = 'running';
  const confirmed = show('four', true, 'done'); await settle();
  assert.equal(confirmed.firstChild.dataset.state, 'done', 'a lagging lookup cannot reopen a completed delivery');
});

test('a general download keeps a basename when its title contains only forbidden characters', async t => {
  const { panel } = await page.load('hyperlink-cards.js'), host = page.add('div'), saved = [];
  const row = { run: run('7'), ref: 'rlink:' + run('7') + ':0', profile: 'voice', work: { name: '???' }, kind: 'audio',
    sha256: require('node:crypto').createHash('sha256').update('sound').digest('hex') };
  t.mock.method(globalThis, 'fetch', async () => new Response('sound', { headers: { 'content-type': 'application/octet-stream' } }));
  panel.show(host, row, { current: () => true, query: async () => ({ name: 'take.mp3' }), moduleOf: () => ({ timeline: false }), renaming: () => ({}) }, { signal: new AbortController().signal });
  const create = document.createElement.bind(document);
  t.mock.method(document, 'createElement', tag => {
    const node = create(tag);
    if (tag === 'a') node.click = () => saved.push(node.download);
    return node;
  });
  host.querySelector('[data-download=file]').click(); await settle();
  assert.deepEqual(saved, ['Ruyi-77777777.mp3']);
  row.work = { edition: 'v2' };
  host.querySelector('[data-download=file]').click(); await settle();
  assert.deepEqual(saved, ['Ruyi-77777777.mp3', 'take-v2.mp3']);
  assert.match(host.textContent, /Download requested|已请求下载/);
});

test('typing in the search of an empty shelf keeps following works in progress', async t => {
  const { mountProject } = await page.load('hyperlink-project.js'), { t: text } = await page.load('i18n.js'), body = page.add('div');
  await page.load('hyperlink-motion.js');
  const job = { run: run('2'), profile: 'motion', operation: 'kimodo_generate', state: 'running', progress: .2, work: { name: 'Jump' } };
  const done = { run: job.run, profile: 'motion', operation: 'kimodo_generate', state: 'done', ref: 'rlink:' + job.run + ':0',
    sha256: sha('c'), type: 'motion.clip', role: 'master', frames: 60, fps: 30, joints: 22, work: { name: 'Jump' } };
  const waiting = { ok: true, items: [], total: 0, unfinished: { running: 1, waiting: 0 }, making: [job] };
  let polled = { ok: true, items: [], total: 1, unfinished: { running: 1, waiting: 0 }, making: [job] };
  const sessionId = 'typing-shelf';
  answers.library = ({ limit }) => limit === 1 ? polled : waiting;
  t.after(() => { delete answers.library; });
  t.mock.timers.enable({ apis: ['setTimeout'] });
  mountProject({ sessionId, thread: {}, backdrop: body, body, foot: page.add('div'), onClose: close => t.after(close) });
  await turns();
  const search = () => body.querySelector('.hl-search input[type=search]');
  assert.ok(search() && body.querySelector('.hl-making')?.textContent.includes('Jump'));
  page.type(search(), 'turn left');
  t.mock.timers.tick(4000); await turns();
  assert.equal(search().value, 'turn left');
  assert.equal(asked.filter(a => a.sessionId === sessionId && a.action === 'library' && a.limit === 1).length, 1);
  polled = { ok: true, items: [done], total: 1 };
  t.mock.timers.tick(4000); await turns();
  assert.ok(body.querySelector('.hl-making')?.textContent.includes(text('hl.making.ready')), 'a finished work still arrives after typing');
  assert.equal(asked.filter(a => a.sessionId === sessionId && a.action === 'library' && a.limit === 1).length, 2);
});
