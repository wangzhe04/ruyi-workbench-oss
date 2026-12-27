'use strict';
// 3.5 面4: what a question of the program and a request for permission say in the new look, and what a press does (public/js/ask-words.js, ask-card.js).
//   1 every sentence of a request is what the program does: whether something is kept (07 toolCallCanUndo), who else may say yes (06i stewardMayAct), and nothing is counted that is not in the call
//   2 when choices are drawn as pictures (the field itself: question-picture.test.js)
//   3 the press: no before yes, the same size; figures, Enter and a hurried second press allow nothing; one question after the other in the same place
//   4 the places: the talk, the card, one after the other; nothing is left of them in the page of today (js/ask-seats.js)
const { after, before, beforeEach, test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-asks-'));
Object.assign(process.env, { HOME: path.join(root, 'home'), USERPROFILE: path.join(root, 'home'), RUYI_HOME: path.join(root, 'data'), WIN_CLAUDE_WORKBENCH_HOME: path.join(root, 'data') });
const work = path.join(root, 'work'); for (const dir of [process.env.RUYI_HOME, work]) fs.mkdirSync(dir, { recursive: true });
after(() => { try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* best effort */ } });
const program = require('../lib/server-internals').loadServerInternals(['NATIVE_TOOL_TIER', 'CLI_TOOL_TIER', 'toolCallCanUndo', 'defaultConfig', 'stewardMayAct', 'PERMISSION_MODES', 'permissionExemptCategories', 'webPayloadReason', 'TOOL_HANDLERS']);
const { openPage, PUBLIC, tick } = require('../lib/page-dom');
const zh = JSON.parse(fs.readFileSync(path.join(PUBLIC, 'locales/zh-CN.json'), 'utf8')), en = JSON.parse(fs.readFileSync(path.join(PUBLIC, 'locales/en-US.json'), 'utf8'));
const said = [], page = openPage({}), api = async (url, options) => { said.push([url, JSON.parse(options.body)]); return { ok: true, delivered: true }; };
before(async () => { const { initI18n } = await page.load('i18n.js'); await initI18n('zh-CN'); });
const inWords = table => (key, params = {}) => { assert.equal(typeof table[key], 'string', key + ' has a text'); return table[key].replace(/\{\{(\w+)\}\}/g, (all, name) => { assert.ok(name in params, `${key} asks for ${name}`); return String(params[name]); }); };
const real = Date.now; let clock = 1_000_000; Date.now = () => clock; after(() => { Date.now = real; });
const later = ms => { clock += ms; };

const wordsFor = async (payload, more = {}, table = zh) => { const { requestWords } = await page.load('ask-words.js'); return requestWords(payload, { t: inWords(table), nobodyElse: true, ...more }); };
const asks = (toolName, input, more = {}) => ({ toolName, input, tier: program.NATIVE_TOOL_TIER[toolName] || program.CLI_TOOL_TIER[toolName] || 'exec', ...program.permissionExemptCategories(toolName, 'exec', input), ...more });

test('a deletion: how many, which ones, and red when they cannot be brought back', async () => {
  const session = { id: 'sess_unitasks0001', cwd: work }, config = { ...program.defaultConfig(), defaultWorkspace: work, workspaces: [{ path: work, read: true, write: true, execute: true }] };
  const names = Array.from({ length: 23 }, (_, i) => `扫描件/合同_${i + 1}.pdf`); fs.mkdirSync(path.join(work, '扫描件')); for (const name of names) fs.writeFileSync(path.join(work, name), 'x');
  fs.writeFileSync(path.join(work, 'large.bin'), Buffer.alloc(7 * 1024 * 1024));
  const kept = await program.toolCallCanUndo('file_delete', { paths: names }, { session, config, workingDir: work }), lost = await program.toolCallCanUndo('file_delete', { path: 'large.bin' }, { session, config, workingDir: work });
  assert.deepEqual([kept, lost], [true, false], 'the program keeps small files, and says itself that it cannot keep a large one');
  const all = await wordsFor(asks('file_delete', { paths: names }, { revertible: kept })), one = await wordsFor(asks('file_delete', { path: 'large.bin' }, { revertible: lost }));
  assert.equal(all.title, '要删掉「扫描件」里的 23 个文件'); assert.equal(all.lost, ''); assert.deepEqual(all.notes, [zh['look.ask.kept']]); assert.equal(all.names.length, 23); assert.equal(all.names[0].name, '合同_1.pdf');
  assert.deepEqual([all.no, all.yes, all.hold], ['不删', '删掉这 23 个', '你不选，就一个也不删。']);
  assert.equal(one.title, '要删掉「large.bin」'); assert.equal(one.lost, '不进回收站，删了找不回来。'); assert.ok(!one.notes.length); assert.deepEqual([one.no, one.yes, one.hold], ['不删', '删掉', '你不选，就不删。']);
  assert.match(String(program.TOOL_HANDLERS.file_delete.handler), /fsp\.unlink\(/, 'the file is unlinked: it does not go to the recycle bin');
  // Several folders: none of them is named. The same name twice: each says where it is. A folder with all that is in it: nobody has counted that.
  const two = await wordsFor(asks('file_delete', { paths: ['a\\x.txt', 'b\\x.txt'] })); assert.equal(two.title, '要删掉 2 个文件'); assert.deepEqual(two.names.map(one2 => one2.name), ['a\\x.txt', 'b\\x.txt']);
  const far = await wordsFor(asks('file_delete', { paths: ['D:\\Photos\\2021\\1.jpg', 'D:/Photos/2021/2.jpg'] }), { threadFolder: work }); assert.equal(far.title, '要删掉「2021」里的 2 个文件'); assert.ok(far.notes.includes('在文件夹：D:\\Photos\\2021'), 'a folder somewhere else is named in full');
  const deep = await wordsFor(asks('file_delete', { paths: ['a', 'b'], recursive: true })); assert.ok(!/个文件/.test(deep.title) && deep.title.includes('里面') && deep.yes === '删掉');
});

test('what cannot be undone is red, and only that; the program never says how many files a command touches', async () => {
  const input = { path: 'a.txt', content: 'x\ny\n', from: 'a', to: 'b', command: 'Get-ChildItem .', code: 'x', shellId: 's1', input: 'dir', url: 'https://example.com/', query: 'q', dest: 'c' };
  for (const [tool, tier] of Object.entries(program.NATIVE_TOOL_TIER).filter(([name]) => !name.startsWith('steward_'))) {
    const w = await wordsFor({ toolName: tool, tier, input, revertible: false }), kept = await wordsFor({ toolName: tool, tier, input, revertible: true });
    assert.equal(Boolean(w.lost), tier !== 'read', `${tool} (${tier}): ${w.lost}`); assert.equal(kept.lost, '', tool);
    assert.ok(w.title && w.no && w.yes && w.hold, tool);
  }
  const command = await wordsFor(asks('powershell_run', { command: 'Get-ChildItem .\\old -Recurse | Remove-Item -Force' }));
  assert.equal(command.title, '要跑一条命令'); assert.equal(command.lost, zh['look.ask.lost.removed']); assert.ok(command.notes.includes('说不准会动到哪些文件。') && command.command.includes('Remove-Item') && !command.names.length);
  assert.equal((await wordsFor(asks('powershell_run', { command: 'npm test' }))).lost, '跑了就撤不回。');
  for (const tool of ['Bash', 'script_run', 'shell_start', 'shell_send']) { const w = await wordsFor(asks(tool, tool === 'script_run' ? { language: 'python', code: 'print(1)' } : tool === 'shell_send' ? { shellId: 's', input: 'dir' } : { command: 'dir' })); assert.ok(w.command && w.notes.includes('说不准会动到哪些文件。'), tool); }
  // Words that leave the computer.
  const long = 'https://example.com/?d=' + 'a'.repeat(900); assert.ok(program.webPayloadReason('web_fetch', { url: long })); assert.equal((await wordsFor({ toolName: 'web_fetch', tier: 'read', input: { url: long }, carriesData: true })).lost, zh['look.ask.lost.sent']);
  assert.equal((await wordsFor({ toolName: 'Read', tier: 'read', input: { file_path: 'D:\\x\\a.txt' } })).notes[0], '只是看，不会改动。');
});

test('every name in the table is a tool of the program, and both languages have every sentence', async () => {
  const { askKind } = await page.load('ask-words.js'), known = new Set([...Object.keys(program.NATIVE_TOOL_TIER), ...Object.keys(program.CLI_TOOL_TIER)]);
  const named = fs.readFileSync(path.join(PUBLIC, 'js/ask-words.js'), 'utf8').match(/const KIND = Object\.freeze\(\{([^}]*)\}/)[1].match(/\w+(?=: ')/g);
  assert.deepEqual(named.filter(name => !known.has(name) && name !== 'PowerShell'), []);   // PowerShell: Claude Code has it on Windows
  assert.equal(askKind('mcp__files__file_delete'), 'other', 'a tool of a connector with the same name: nothing is said that only ours does');
  const strange = await wordsFor({ toolName: 'mcp__files__wipe', tier: 'exec', input: { target: 'all' }, revertible: false }); assert.deepEqual([strange.title, strange.lost, strange.bare], ['要做一步：mcp__files__wipe', '做了就撤不回。', true], 'nothing says what it does: the call itself stands there open');
  for (const table of [zh, en]) for (const name of [...known].filter(one => !one.startsWith('steward_'))) for (const revertible of [true, false]) await wordsFor({ toolName: name, tier: 'exec', input: { path: 'a/b.txt', content: 'x', from: 'a', to: 'b', command: 'dir', code: '1', input: 'dir', url: 'https://e.com', query: 'q', shellId: 's' }, revertible }, { nobodyElse: false }, table);
  assert.deepEqual(Object.keys(zh).filter(key => key.startsWith('look.ask.')).filter(key => !en[key]), []);
  for (const key of Object.keys(en).filter(one => one.startsWith('look.ask.'))) assert.deepEqual((en[key].match(/\{\{\w+\}\}/g) || []).sort(), (zh[key].match(/\{\{\w+\}\}/g) || []).sort(), key);
});

test('"until you choose, nothing happens" stands there only where nobody else may say yes', async () => {
  const { onlyYou } = await page.load('ask-words.js'), on = { stewardEnabledV1: true, permissionMode: 'default' };
  for (const mode of program.PERMISSION_MODES) if (onlyYou({ permissionMode: mode }, on)) for (const tier of ['read', 'edit', 'exec']) assert.equal(program.stewardMayAct(mode, 'permission', tier), 'propose', `${mode} ${tier}`);
  assert.equal(onlyYou({ permissionMode: 'default' }, on), true); assert.equal(onlyYou({ permissionMode: 'auto' }, on), false); assert.equal(onlyYou({ permissionMode: 'auto' }, { stewardEnabledV1: false }), true);
  assert.equal(onlyYou(null, on), false, 'a thread this page knows nothing about'); assert.equal(onlyYou({ permissionMode: 'default', origin: 'schedule' }, on), false, 'a scheduled run may have a level of its own');
  assert.equal((await wordsFor(asks('file_delete', { path: 'a' }), { nobodyElse: false })).hold, zh['look.ask.hold.steward']);
});

test('choices stand side by side only when each of them has a picture', async () => {
  const { inPictures, isPlain, modeOfQuestion } = await page.load('ask-words.js'), one = { label: 'a', image: 'a.png' };
  assert.equal(inPictures({ options: [one, one, one] }), true); assert.equal(inPictures({ options: [one, { label: 'b' }] }), false); assert.equal(inPictures({ options: [one] }), false);
  assert.equal(modeOfQuestion({ options: [] }), 'text'); assert.equal(modeOfQuestion({ options: [one], multiSelect: true }), 'multiple'); assert.equal(isPlain([{ options: [one] }, { from: { name: 'x' } }]), false);
});

/* ═════ the press ═════ */
async function card(item, more = {}) {
  const { createAskCard } = await page.load('ask-card.js'), did = []; let node = null;
  const own = { api, folder: () => '', describe: () => ({}), toolName: name => name, title: () => '线程', nobodyElse: () => true, engine: () => '', drafts: new Map(), canAlways: () => true, peers: () => [], errorText: error => error.message,
    decide: async (one, behavior, extra) => { did.push([behavior, extra]); return 'told'; }, lasting: (one, how) => did.push(['lasting', how]), answered: (one, how) => did.push(['answered', how]), changed: () => { node = cards.draw(node, item, 'talk'); }, ...more };
  const cards = createAskCard(own); node = cards.draw(null, item, 'talk'); page.document.body.append(node);
  const press = async (button, detail = 1) => { button.onpointerdown?.({}); button.dispatchEvent(new page.Event('click', { detail, bubbles: true })); await tick(); };
  return { cards, did, press, node: () => node, on: selector => node.querySelector(selector), all: selector => [...node.querySelectorAll(selector)], key: (target, key) => { const event = new page.Event('keydown', { key, bubbles: true }); target.dispatchEvent(event); return event; } };
}
beforeEach(() => { said.length = 0; page.document.body.replaceChildren(); });
const permission = (more = {}) => ({ id: 'p' + clock, type: 'permission', sessionId: 's', addedAt: 0, deadlineAt: 0, payload: { ...asks('file_delete', { paths: ['a/1.txt', 'a/2.txt'] }), ...more } });
const question = questions => ({ id: 'q' + clock, type: 'question', sessionId: 's', addedAt: 0, deadlineAt: 0, payload: { questions } });

test('a request: red first, no before yes, and only a deliberate press says yes', async () => {
  const c = await card(permission({ tier: 'exec' })), order = [...c.node().children].map(one => one.className);
  assert.ok(order.indexOf('look-asked-lost') === 1 && order[0] === 'look-asked-title', order.join(' > ')); assert.deepEqual(c.all('.look-pair button').map(one => one.textContent), ['不删', '删掉这 2 个']);
  const [no, yes] = c.all('.look-pair button'); assert.equal(yes.className, no.className, 'neither is the larger or the louder one');
  await c.press(yes); assert.deepEqual(c.did, [], 'it has only just come under the hand');
  later(700); for (const key of ['1', '2', 'Enter']) { c.key(yes, key); c.key(c.node(), key); } assert.equal(c.key(yes, 'Enter').defaultPrevented, true); assert.deepEqual(c.did, []); assert.equal(c.on('.look-asked-hold').textContent, zh['look.ask.notEnter']);
  await c.press(yes); assert.deepEqual(c.did, [['allow', undefined], ['lasting', { thread: false, always: false }], ['answered', { no: false, gone: false }]]);
  const d = await card(permission({ tier: 'exec' })); later(700); await d.press(d.all('.look-pair button')[0]); assert.deepEqual(d.did[0], ['deny', { message: zh['permission.request.denied'] }]);
  await d.press(d.all('.look-pair button')[1]); assert.equal(d.did.filter(one => one[0] === 'allow').length, 0, 'once is enough');
});

test('it did not arrive: the answers come back, and nothing is noted for later', async () => {
  const c = await card(permission({ tier: 'edit', revertible: true }), { decide: async () => '' }); later(700); await c.press(c.all('.look-pair button')[1]);
  assert.deepEqual(c.did, []); assert.ok(c.all('.look-pair button').every(one => !one.disabled));
  const gone = await card(permission({ tier: 'edit', revertible: true }), { decide: async () => 'gone' }); later(700); await gone.press(gone.all('.look-pair button')[1]); assert.deepEqual(gone.did, [['answered', { no: false, gone: true }]], 'answered elsewhere: this yes counts for nothing');
});

test('"do not ask again" is offered where the program takes it, and goes with the yes', async () => {
  const c = await card(permission({ tier: 'edit', revertible: true })), boxes = c.all('.look-asked-lasting input'); assert.equal(boxes.length, 2); boxes[0].checked = true; boxes[0].onchange(); later(700);
  await c.press(c.all('.look-pair button')[1]); assert.deepEqual(c.did.slice(0, 2), [['allow', { scope: 'session' }], ['lasting', { thread: true, always: false }]]);
  assert.equal((await card(permission({ tier: 'exec' }))).all('.look-asked-lasting').length, 0); assert.equal((await card(permission({ tier: 'edit', alwaysAsk: true }))).all('.look-asked-lasting').length, 0);
});

test('one press answers a question; the second one stands in the same place, and a hurried press does not reach it', async () => {
  const two = [{ id: 'a', question: '谁值 2 日？', options: [{ id: 'x', label: '陈晓' }, { id: 'y', label: '李明' }] }, { id: 'b', question: '谁值 3 日？', options: [{ id: 'x', label: '陈晓' }, { id: 'y', label: '李明' }] }];
  const c = await card(question(two)), wait = async () => { for (let i = 0; i < 12; i++) await page.wait(25); }; later(700);
  await c.press(c.all('.look-choice')[0]); await wait(); assert.equal(c.on('.look-asked-title span').textContent, '谁值 3 日？'); assert.equal(c.on('.look-asked-title small').textContent, '第 2 问，共 2 问'); assert.deepEqual(said, [], 'nothing leaves before the last one');
  await c.press(c.all('.look-choice')[0]); await wait(); assert.deepEqual(said, []);
  later(700); await c.press(c.on('[data-focus="back"]')); assert.equal(c.on('.look-asked-title span').textContent, '谁值 2 日？'); later(700); await c.press(c.all('.look-choice')[1]); await wait();
  later(700); c.key(c.all('.look-choice')[0], '1'); await wait();
  assert.equal(said.length, 1); assert.deepEqual(said[0][1].answers.map(one => one.selectedOptionIds), [['y'], ['x']]); assert.deepEqual(c.did, [['answered', { said: '陈晓' }]]);
});

test('words in the large box: the answer to the question one is at, or a no with a reason — never a yes', async () => {
  const c = await card(question([{ id: 'a', question: '一？', options: [{ label: 'x' }] }, { id: 'b', question: '二？', options: [{ label: 'x' }] }])); later(700);
  assert.equal(await c.cards.take(question([{ id: 'a', question: '一？' }]), '随便'), false, 'one question alone goes the usual way');
  const item = question([{ id: 'a', question: '一？', options: [{ label: 'x' }] }, { id: 'b', question: '二？', options: [{ label: 'x' }] }]), d = await card(item); assert.equal(await d.cards.take(item, '都行'), ''); assert.equal(d.on('.look-asked-title span').textContent, '二？'); assert.match(await d.cards.take(item, '再说'), /接着做/); assert.deepEqual(said[0][1].answers.map(one => one.otherText), ['都行', '再说']);
  const ask = permission({ tier: 'exec' }), e = await card(ask); later(700);
  await assert.rejects(e.cards.take(ask, '好，删吧'), error => error.status === 409 && error.message.includes('不删') && error.message.includes('删掉这 2 个')); assert.deepEqual(e.did, [], 'it says first what these words will be');
  await assert.rejects(e.cards.take(ask, '好，删吧')); later(700); assert.equal(await e.cards.take(ask, '好，删吧'), zh['look.ask.toldInstead']);
  for (const what of ['', 'gone']) { const lost = permission({ tier: 'exec' }), f = await card(lost, { decide: async () => what }); later(700); await assert.rejects(f.cards.take(lost, '换个做法')); later(700); await assert.rejects(f.cards.take(lost, '换个做法'), error => error.message === zh['look.ask.notTold'], 'words that reached nobody stay in the box'); } assert.equal(e.did[0][0], 'deny'); assert.ok(e.did[0][1].message.includes('好，删吧'));
});
test('the same thing asked for several times in one thread: one yes for those that stand there', async () => {
  const both = [permission({ tier: 'edit', revertible: true }), { ...permission({ tier: 'edit', revertible: true }), id: 'other' }], done = [], c = await card(both[0], { peers: () => both, answered: one => done.push(one.id) }), all = c.on('[data-focus="peers"]');
  assert.equal(all.textContent, '这 2 件一样的都可以'); await c.press(all); assert.deepEqual(c.did, []); assert.equal(c.key(all, 'Enter').defaultPrevented, true, 'Enter says yes to nothing'); later(700); await c.press(all); assert.deepEqual(c.did, [['allow', undefined], ['allow', undefined]], 'and nothing is noted for later ones'); assert.deepEqual(done, both.map(one => one.id));
});

test('where it stands: what the open thread asks in the talk, one after the other; the rest knocks and comes in a card', async () => {
  const { createAskSeats } = await page.load('ask-seats.js'), { questions } = await page.load('thread-say.js'), html = page.document.documentElement, $ = id => page.document.getElementById(id); page.fromIndex(); html.setAttribute('data-shell-mode', 'classic');
  const above = page.document.createElement('div'); above.className = 'look-above'; page.document.querySelector('.chat-pane .composer').append(above); let list = [];
  const state = { currentSession: { id: 's', permissionMode: 'default' }, sessions: [], config: { stewardEnabledV1: true } }, settled = [], seats = createAskSeats({ api, state, queue: () => ({ redraw: () => seats.paint(list) }), describe: () => ({}), toolName: name => name, title: item => '线程 ' + item.sessionId, engine: () => '', drafts: new Map(), canAlways: () => false, folder: () => '',
    decide: async () => 'told', lasting() {}, settle: item => { settled.push(item.id); list = list.filter(one => one !== item); seats.paint(list); }, column: () => '', open() {}, attending: () => false, errorText: String });
  const talk = () => $('messages').lastElementChild, mine = [{ ...permission(), id: 'a' }, { ...permission(), id: 'b' }], other = { ...permission(), id: 'c', sessionId: 'far' };
  html.setAttribute('data-look', 'next'); list = [...mine, other]; seats.paint(list);
  assert.equal(talk().className, 'look-asking'); assert.equal(talk().querySelectorAll('.look-asked').length, 1); assert.ok(talk().textContent.includes('后面还有 1 件在排队')); assert.equal(questions.box(), 'look.ask.insteadFiles'); assert.deepEqual(seats.viewing(), ['s']);
  assert.ok(above.textContent.includes('线程 far') && !page.document.querySelector('.look-card')); seats.open(other); assert.equal(page.document.querySelector('.look-card').dataset.thread, 'far'); assert.equal(page.document.activeElement, page.document.querySelector('.look-card')); assert.deepEqual(seats.viewing(), ['s', 'far']);
  assert.equal(seats.escape(), true); assert.equal(seats.escape(), false); assert.deepEqual(settled, [], 'Esc answers nothing'); assert.equal(page.document.activeElement.id, 'promptInput');
  seats.open(other); state.currentSession = { id: 'far', permissionMode: 'default' }; seats.paint(list); assert.ok(!page.document.querySelector('.look-card')); assert.equal(talk().firstChild.dataset.id, 'c', 'gone there: the card is gone, and it stands in the talk');
  const wide = page.width; page.width = 375; list = [other]; seats.paint(list); const plain = questions.box(); list = [{ ...other, payload: { ...other.payload, toolName: 'file_delete' } }]; seats.paint(list); assert.deepEqual([plain, questions.box()], ['look.ask.insteadShort', 'look.ask.insteadShort'], 'a box as narrow as a phone has room for a short sentence'); page.width = wide;
  html.removeAttribute('data-look'); seats.paint([]); assert.ok(!page.document.querySelector('.look-asked, .look-card, .look-knock')); assert.equal($('messages').classList.contains('has-ask'), false); assert.equal(questions.box(), '');
});
