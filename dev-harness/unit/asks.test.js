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
const deletion = (paths, revertible = false) => asks('file_delete', { paths }, { revertible, fileImpact: { kind: 'delete', paths, partial: false } });

test('a deletion: how many, which ones, and red when they cannot be brought back', async () => {
  const session = { id: 'sess_unitasks0001', cwd: work }, config = { ...program.defaultConfig(), defaultWorkspace: work, workspaces: [{ path: work, read: true, write: true, execute: true }] };
  const names = Array.from({ length: 23 }, (_, i) => `扫描件/合同_${i + 1}.pdf`); fs.mkdirSync(path.join(work, '扫描件')); for (const name of names) fs.writeFileSync(path.join(work, name), 'x');
  fs.writeFileSync(path.join(work, 'large.bin'), Buffer.alloc(7 * 1024 * 1024));
  const kept = await program.toolCallCanUndo('file_delete', { paths: names }, { session, config, workingDir: work }), lost = await program.toolCallCanUndo('file_delete', { path: 'large.bin' }, { session, config, workingDir: work });
  assert.deepEqual([kept, lost], [true, false], 'the program keeps small files, and says itself that it cannot keep a large one');
  const all = await wordsFor(deletion(names, kept)), one = await wordsFor(asks('file_delete', { path: 'large.bin' }, { revertible: lost }));
  assert.equal(all.title, '要删掉「扫描件」里的 23 个文件'); assert.equal(all.lost, ''); assert.deepEqual(all.notes, [zh['look.ask.kept']]); assert.equal(all.names.length, 23); assert.equal(all.names[0].name, '合同_1.pdf');
  assert.deepEqual([all.no, all.yes, all.hold], ['不删', '删掉这 23 个', '你不选，就一个也不删。']);
  assert.equal(one.title, '要删掉「large.bin」'); assert.equal(one.lost, '不进回收站，删了可能找不回来。'); assert.ok(!one.notes.length); assert.deepEqual([one.no, one.yes, one.hold], ['不删', '删掉', '你不选，就不删。']);
  assert.match(String(program.TOOL_HANDLERS.file_delete.handler), /removeFileOriginal\(/, 'the file is put aside and unlinked: it does not go to the recycle bin');
  // Several folders: none of them is named. The same name twice: each says where it is. A folder with all that is in it: nobody has counted that.
  const two = await wordsFor(deletion(['a\\x.txt', 'b\\x.txt'])); assert.equal(two.title, '要删掉 2 个文件'); assert.deepEqual(two.names.map(one2 => one2.name), ['a\\x.txt', 'b\\x.txt']);
  const far = await wordsFor(deletion(['D:\\Photos\\2021\\1.jpg', 'D:/Photos/2021/2.jpg']), { threadFolder: work }); assert.equal(far.title, '要删掉「2021」里的 2 个文件'); assert.ok(far.notes.includes('在文件夹：D:\\Photos\\2021'), 'a folder somewhere else is named in full');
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
  assert.equal((await wordsFor(asks('powershell_run', { command: 'npm test' }))).lost, '命令做了什么，如意撤不回。');
  for (const tool of ['Bash', 'script_run', 'shell_start', 'shell_send']) { const w = await wordsFor(asks(tool, tool === 'script_run' ? { language: 'python', code: 'print(1)' } : tool === 'shell_send' ? { shellId: 's', input: 'dir' } : { command: 'dir' })); assert.ok(w.command && w.notes.includes('说不准会动到哪些文件。'), tool); }
  // Words that leave the computer.
  const long = 'https://example.com/?d=' + 'a'.repeat(900); assert.ok(program.webPayloadReason('web_fetch', { url: long })); assert.equal((await wordsFor({ toolName: 'web_fetch', tier: 'read', input: { url: long }, carriesData: true })).lost, zh['look.ask.lost.sent']);
  assert.equal((await wordsFor({ toolName: 'Read', tier: 'read', input: { file_path: 'D:\\x\\a.txt' } })).notes[0], '只是看，不会改动。');
});

test('a reversible download still discloses data in the URL', async () => {
  const input = { url: 'https://example.com/?q=' + 'x'.repeat(900), dest: 'new.txt' };
  const config = { ...program.defaultConfig(), defaultWorkspace: work, workspaces: [{ path: work, read: true, write: true }] };
  const revertible = await program.toolCallCanUndo('http_download', input, { session: { id: 'sess_unitasks0001', cwd: work }, config, workingDir: work });
  const carriesData = Boolean(program.webPayloadReason('http_download', input));
  assert.ok(revertible && carriesData);
  const w = await wordsFor(asks('http_download', input, { revertible, carriesData }));
  assert.equal(w.lost, zh['look.ask.lost.sent']);
  assert.ok(w.lostShort && !w.notes.includes(zh['look.ask.kept']));
});

test('copy and move disclose possible replacement for single files and batches', async () => {
  const file = { from: 'a', to: 'b' };
  for (const tool of ['file_copy', 'file_move']) for (const input of [file, { items: [file, { from: 'c', to: 'd' }] }]) {
    for (const overwrite of [false, true, 1]) {
      const w = await wordsFor(asks(tool, { ...input, overwrite }, { revertible: true }));
      assert.equal(w.notes.includes(zh['look.ask.overwrite']), Boolean(overwrite), tool);
    }
  }
});

test('the preview uses the field the tool reads, even with extra arguments', async () => {
  for (const [name, key] of [['script_run', 'code'], ['shell_send', 'input'], ['web_fetch', 'url'], ['web_search', 'query']]) {
    const input = { command: 'other', url: 'other', [key]: 'actual' };
    assert.equal((await wordsFor(asks(name, input))).command, 'actual', name);
  }
  assert.equal((await wordsFor(asks('file_edit', { path: 'a', content: 'other', newText: 'actual' }))).sent, 'actual');
  const move = await wordsFor(asks('file_move', { to: 'other', items: [{ from: 'a', to: 'actual' }] }));
  assert.match(move.title, /actual/);
  const copy = await wordsFor(asks('file_copy', { items: [{ from: 'a', to: 'one' }, { from: 'b', to: 'two' }] }));
  assert.deepEqual(copy.names.map(row => row.name), ['a → one', 'b → two']);
  const single = await wordsFor(deletion(['D:\\outside\\a']));
  assert.ok(single.notes.some(text => text.includes('D:\\outside')));
  assert.ok((await wordsFor(asks('file_delete', { path: 'a', recursive: 1 }))).title.includes('里面'));
});

test('every name in the table is a tool of the program, and both languages have every sentence', async () => {
  const { askKind } = await page.load('ask-words.js'), known = new Set([...Object.keys(program.NATIVE_TOOL_TIER), ...Object.keys(program.CLI_TOOL_TIER)]);
  const named = fs.readFileSync(path.join(PUBLIC, 'js/ask-words.js'), 'utf8').match(/const KIND = Object\.freeze\(\{([^}]*)\}/)[1].match(/\w+(?=: ')/g);
  assert.deepEqual(named.filter(name => !known.has(name) && name !== 'PowerShell'), []);   // PowerShell: Claude Code has it on Windows
  assert.equal(askKind('mcp__files__file_delete'), 'other', 'a tool of a connector with the same name: nothing is said that only ours does');
  const strange = await wordsFor({ toolName: 'mcp__files__wipe', tier: 'exec', input: { target: 'all' }, revertible: false }); assert.deepEqual([strange.title, strange.lost, strange.bare], ['要做一步：mcp__files__wipe', '这一步如意撤不回。', true], 'nothing says what it does: the call itself stands there open');
  for (const table of [zh, en]) for (const name of [...known].filter(one => !one.startsWith('steward_'))) for (const revertible of [true, false]) await wordsFor({ toolName: name, tier: 'exec', input: { path: 'a/b.txt', content: 'x', from: 'a', to: 'b', command: 'dir', code: '1', input: 'dir', url: 'https://e.com', query: 'q', shellId: 's' }, revertible }, { nobodyElse: false }, table);
  assert.deepEqual(Object.keys(zh).filter(key => key.startsWith('look.ask.')).filter(key => !en[key]), []);
  for (const key of Object.keys(en).filter(one => one.startsWith('look.ask.'))) assert.deepEqual((en[key].match(/\{\{\w+\}\}/g) || []).sort(), (zh[key].match(/\{\{\w+\}\}/g) || []).sort(), key);
});

test('permission notes account for the steward and the actual deadline', async () => {
  const { onlyYou } = await page.load('ask-words.js'), on = { stewardEnabledV1: true, permissionMode: 'default' };
  for (const mode of program.PERMISSION_MODES) if (onlyYou({ permissionMode: mode }, on)) for (const tier of ['read', 'edit', 'exec']) assert.equal(program.stewardMayAct(mode, 'permission', tier), 'propose', `${mode} ${tier}`);
  assert.equal(onlyYou({ permissionMode: 'default' }, on), true); assert.equal(onlyYou({ permissionMode: 'auto' }, on), false); assert.equal(onlyYou({ permissionMode: 'auto' }, { stewardEnabledV1: false }), true);
  assert.equal(onlyYou(null, on), false, 'a thread this page knows nothing about'); assert.equal(onlyYou({ permissionMode: 'default', origin: 'schedule' }, on), false, 'a scheduled run may have a level of its own');
  assert.equal((await wordsFor(asks('file_delete', { path: 'a' }), { nobodyElse: false })).hold, zh['look.ask.hold.steward']);
  assert.notEqual((await wordsFor({ ...asks('file_delete', { path: 'a' }), onlyPerson: true }, { nobodyElse: false })).hold, zh['look.ask.hold.steward'], 'what the steward never answers does not promise that');
  const { untilWords } = await page.load('ask-words.js');
  assert.match(untilWords(0, inWords(zh)), /还剩 0 秒/);
});

test('choices stand side by side only when each of them has a picture', async () => {
  const { inPictures, isPlain, modeOfQuestion } = await page.load('ask-words.js'), one = { label: 'a', image: 'a.png' };
  assert.equal(inPictures({ options: [one, one, one] }), true); assert.equal(inPictures({ options: [one, { label: 'b' }] }), false); assert.equal(inPictures({ options: [one] }), false);
  assert.equal(inPictures({ options: [one, { label: 'b', image: '\ud800.png' }] }), false);
  assert.equal(inPictures({ options: [one, { label: 'b', image: '🌙.png' }] }), true);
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
const permission = (more = {}) => ({ id: 'p' + clock, type: 'permission', sessionId: 's', addedAt: 0, deadlineAt: 0, payload: { ...deletion(['a/1.txt', 'a/2.txt']), ...more } });
const question = questions => ({ id: 'q' + clock, type: 'question', sessionId: 's', addedAt: 0, deadlineAt: 0, payload: { questions } });

test('expanded arguments include the executable tail beyond the preview', async () => {
  const input = { language: 'python', code: '#' + 'x'.repeat(200001) + '\nprint(42)' };
  const c = await card(permission(asks('script_run', input)));
  assert.ok(!c.on('.look-pre').textContent.includes('print(42)'));
  await c.press(c.on('[data-focus="raw"]'));
  const details = c.on('.is-raw').textContent;
  assert.ok(details.includes('print(42)'));
  assert.deepEqual(JSON.parse(details.slice(details.indexOf('\n') + 1)), input);
  assert.deepEqual(c.did, []);
});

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

test('clearing the thread grant clears the wider grant too', async () => {
  const c = await card(permission()), boxes = () => c.all('.look-asked-lasting input');
  const fold = () => c.on('details.look-asked-lasting');
  const toggle = box => {
    page.fire(box, 'pointerdown');
    box.checked = !box.checked;
    if (box.dispatchEvent(new page.Event('click', { bubbles: true, detail: 1 }))) page.fire(box, 'change');
    else box.checked = !box.checked;
  };
  assert.equal(fold()?.open, false, 'automatic permissions start folded');
  fold().open = true; fold().ontoggle();
  toggle(boxes()[1]); assert.ok(boxes().every(box => !box.checked), 'a hurried press cannot add a grant');
  later(700); toggle(boxes()[1]);
  assert.ok(boxes()[0].checked);
  assert.equal(fold().open, true);
  fold().open = false; fold().ontoggle();
  assert.equal(c.on('summary').textContent, '所有对话自动允许「file_delete」…');
  assert.ok(boxes().every(box => box.checked));
  later(1200); fold().open = true; fold().ontoggle();
  later(350); await c.press(c.on('[data-answer="yes"]')); assert.deepEqual(c.did, []);
  toggle(boxes()[0]);
  assert.ok(!boxes()[1].checked);
  assert.equal(c.on('summary').textContent, zh['look.ask.lasting']);
  later(800); await c.press(c.on('[data-answer="yes"]'));
  assert.deepEqual(c.did[0], ['allow', undefined]);
  assert.deepEqual(c.did[1], ['lasting', { thread: false, always: false }]);
});

test('a redraw before the details toggle event keeps the visible permission choices', async () => {
  const c = await card(permission()), fold = () => c.on('.look-asked-lasting');
  fold().open = true;
  await c.press(c.on('[data-focus="raw"]'));
  assert.ok(fold().open);
  const box = c.on('[data-focus="thread"]');
  box.checked = true; box.onchange();
  fold().open = false;
  await c.press(c.on('[data-focus="raw"]'));
  assert.equal(fold().open, false);
  assert.equal(c.on('summary').textContent, '本对话自动允许「file_delete」…');
  later(700); await c.press(c.on('[data-answer="no"]'));
  assert.deepEqual(c.did.map(one => one[0]), ['deny', 'answered']);
});

test('thread consent explains the scope beyond the preview in both languages', async () => {
  const c = await card(permission({ tier: 'edit', revertible: true }));
  const label = c.on('[data-focus="thread"]').parentNode.textContent;
  assert.match(label, /file_delete.*其他文件.*无法撤销/);
  assert.match(en['look.ask.thread'], /eligible.*{{tool}}.*other files.*cannot be undone/i);
});

test('a late success after Stop does not grant the tool to the thread or save a rule', async () => {
  let valid = true;
  const c = await card(permission(), { pending: () => () => valid, decide: async () => { valid = false; return 'told'; } });
  const box = c.on('[data-focus="always"]'); box.checked = true; box.onchange();
  later(700); await c.press(c.on('[data-answer="yes"]'));
  assert.deepEqual(c.did, [['answered', { no: false, gone: false }]]);
});

test('old controls, repeated number keys and an answer already settled elsewhere do nothing', async () => {
  const c = await card(permission()), yes = c.on('[data-answer="yes"]');
  later(700); await c.press(c.on('[data-focus="raw"]')); later(700);
  await c.press(yes, 0); assert.deepEqual(c.did, []);
  const item = question([{ question: 'Which?', options: ['a', 'b'] }]), d = await card(item);
  later(700); d.node().dispatchEvent(new page.Event('keydown', { key: '1', repeat: true, bubbles: true }));
  assert.equal(d.on('.look-choice').disabled, false);
  d.key(d.node(), '2'); d.cards.forget(item.id); await page.wait(250);
  assert.deepEqual(said, []);
});

test('enlarged multiple choice pictures keep all selections until explicit submission', async () => {
  const item = question([{ question: 'Which?', multiSelect: true, options: [{ label: 'a', image: 'a.png' }, { label: 'b', image: 'b.png' }] }]);
  const c = await card(item, { api: (url, opts) => opts ? api(url, opts) : Promise.resolve({}) });
  later(700); await c.press(c.on('.look-choice')); await c.press(c.on('[data-focus="larger"]')); later(700);
  await c.press(page.document.querySelectorAll('.look-larger .look-even')[1]); await page.wait(250);
  assert.deepEqual(said, []);
  assert.deepEqual(c.all('.look-choice').map(b => b.getAttribute('aria-pressed')), ['true', 'true']);
  await c.press(c.on('[data-focus="done"]'));
  assert.deepEqual(said, [], 'closing the enlarged pictures shields the button underneath');
  later(700); await c.press(c.on('[data-focus="done"]'));
  assert.deepEqual(said[0][1].answers[0].answer, ['a', 'b']);
});

test('the report and drawer share the sending state and discard confirmations after edits', async () => {
  const item = question([{ question: 'Entry?', from: { name: 'Example', says: 'Entry?' } }]);
  const pending = Promise.withResolvers(), calls = [];
  const c = await card(item, { api: (url, opts) => { calls.push(JSON.parse(opts.body)); return pending.promise; } });
  const row = c.cards.draw(null, item, 'row'), side = c.cards.draw(null, item, 'side');
  page.document.body.append(row, side);
  page.type(row.querySelector('textarea'), 'sample');
  const submit = node => node.querySelector('[data-focus="submit"]');
  assert.equal(side.querySelector('textarea').value, 'sample');
  later(700); await c.press(submit(row));
  assert.ok(submit(side).disabled && side.querySelector('.ask-direct-decline').disabled);
  pending.reject({ code: 'question.value_protected', params: { kinds: ['EMAIL'] } }); await tick();
  assert.ok(!submit(side).disabled && !side.querySelector('.ask-direct-decline').disabled);
  const confirm = row.querySelector('.ask-direct-protected button');
  assert.ok(confirm);
  page.type(side.querySelector('textarea'), 'changed');
  assert.equal(row.querySelector('textarea').value, 'changed');
  assert.equal(row.querySelector('.ask-direct-protected'), null);
  later(700); await c.press(confirm);
  assert.equal(calls.length, 1);
});

test('a second press cannot confirm a protected form as the warning appears', async () => {
  const calls = [], item = question([{ question: 'Name?', from: { name: 'Example', says: 'Name?' } }]);
  const c = await card(item, { api: async (url, opts) => {
    const answer = JSON.parse(opts.body); calls.push(answer);
    if (!answer.confirmed) throw { code: 'question.value_protected', params: { kinds: ['EMAIL'] } };
    return { ok: true, delivered: true };
  } });
  const field = c.on('textarea'); field.value = 'sample'; field.dispatchEvent(new page.Event('input', { bubbles: true }));
  later(700); await c.press(c.on('[data-focus="submit"]'));
  const confirm = c.on('.ask-direct-protected button');
  await c.press(confirm); assert.equal(calls.length, 1);
  later(700); await c.press(confirm); assert.equal(calls[1].confirmed, true);
});

for (const settled of [true, false]) test('a rejected form explains that the question ended ' + (settled ? 'after settlement' : 'before settlement'), async () => {
  const tray = page.add('div', 'toastTray'), pending = Promise.withResolvers();
  const item = question([{ question: 'Entry?', from: { name: 'Example', says: 'Entry?' } }]);
  const c = await card(item, { api: () => pending.promise });
  page.type(c.on('textarea'), 'sample');
  later(700); await c.press(c.on('[data-focus="submit"]'));
  assert.ok(c.on('[data-focus="submit"]').disabled);
  if (settled) { c.cards.forget(item.id); c.node().remove(); }
  pending.reject({ code: 'question.not_pending' }); await tick();
  assert.equal(tray.textContent, zh['error.api.questionNotPending']);
  assert.deepEqual(c.did, settled ? [] : [['answered', { gone: true }]]);
});

test('a failed decline dismisses the previous confirmation and keeps the draft', async () => {
  page.add('div', 'toastTray');
  const calls = [], item = question([{ question: 'Entry?', from: { name: 'Example', says: 'Entry?' } }]);
  const c = await card(item, { api: async (url, opts) => {
    const answer = JSON.parse(opts.body); calls.push(answer);
    if (answer.declined) throw { code: 'question.delivery_failed' };
    throw { code: 'question.value_protected', params: { kinds: ['EMAIL'] } };
  } });
  page.type(c.on('textarea'), 'sample');
  later(700); await c.press(c.on('[data-focus="submit"]'));
  const confirm = c.on('.ask-direct-protected button'); assert.ok(confirm);
  later(700); await c.press(c.on('.ask-direct-decline'));
  assert.ok(calls[1].declined); assert.deepEqual(calls[1].answers, []);
  assert.ok(!c.on('[data-focus="submit"]').disabled);
  assert.equal(c.on('textarea').value, 'sample');
  assert.ok(!c.on('.ask-direct-protected'));
  later(700); await c.press(confirm); assert.equal(calls.length, 2);
});

test('switching languages keeps an in-flight form and its confirmation on the visible card', async context => {
  const { setLocale } = await page.load('i18n.js');
  context.after(() => setLocale('zh-CN'));
  const item = question([{ question: 'Entry?', from: { name: 'Example', says: 'Entry?' } }]);
  const pending = Promise.withResolvers(), calls = [];
  const c = await card(item, { api: (url, opts) => {
    calls.push(JSON.parse(opts.body));
    return calls.length === 1 ? pending.promise : { ok: true, delivered: true };
  } });
  const change = async locale => { await setLocale(locale); c.cards.draw(c.node(), item, 'talk'); };
  const submit = () => c.on('[data-focus="submit"]'), confirm = () => c.on('.ask-direct-protected button');
  const field = c.on('textarea'); field.value = 'sample'; page.fire(field, 'input');
  later(700); await c.press(submit()); await change('en-US');
  assert.equal(c.on('textarea').value, 'sample');
  assert.equal(submit().textContent, en['ask.sending']);
  assert.ok(submit().disabled && c.on('.ask-direct-decline').disabled);
  pending.reject({ code: 'question.value_protected', params: { kinds: ['EMAIL'] } }); await tick();
  assert.equal(confirm()?.textContent, en['ask.direct.sendAnyway']);
  await change('zh-CN');
  assert.equal(confirm()?.textContent, zh['ask.direct.sendAnyway']);
  await c.press(confirm()); assert.equal(calls.length, 1);
  later(700); await c.press(confirm());
  assert.equal(calls[1].confirmed, true);
  assert.deepEqual(calls[1].answers, calls[0].answers);
});

test('a later question can reuse the same path for a different picture', async () => {
  const previews = [], options = [{ label: 'a', image: 'a.png' }, { label: 'b', image: 'b.png' }];
  const item = question([{ question: 'Which?', options }]), c = await card(item, { api: async url => { previews.push(url); return {}; } });
  c.cards.forget(item.id); later(700); c.cards.draw(null, question(item.payload.questions), 'talk');
  assert.equal(previews.length, 4);
});

test('the desktop banner says stopping while the file is pending, then says the hands are free', async () => {
  const { showDesktopHands } = await page.load('desktop-hands.js'), bar = page.document.createElement('div');
  bar.id = 'desktopHandsBar'; page.document.body.append(bar);
  for (const stopping of [true, false]) {
    showDesktopHands({ stopped: { why: 'person', said: true, stopping } });
    assert.equal(bar.firstChild.textContent, zh[stopping ? 'desktopHands.stopping' : 'desktopHands.said']);
  }
});

test('a spoken refusal on a permission card is sent as spoken', async () => {
  for (const words of ['不', '不行']) {
    const item = permission(), c = await card(item);
    await c.cards.take(item, words, true, true);
    assert.deepEqual([c.did[0][0], c.did[0][1].spoken], ['deny', true]);
  }
});

test('one answer of several that was said marks what is sent', async () => {
  for (const spoken of [false, true]) {
    const item = question([{ id: 'a', question: 'One?' }, { id: 'b', question: 'Two?' }]), sent = [], c = await card(item, { api: async (url, { body }) => { sent.push(JSON.parse(body)); return { ok: true, delivered: true }; } });
    await c.cards.take(item, 'A', false, spoken); later(700); await c.cards.take(item, 'B'); assert.deepEqual(sent.map(row => row.spoken), [spoken ? true : undefined]);
  }
});

test('a question with only a header uses the header of the current step in the report', async () => {
  const item = question([{ header: 'First', options: ['A'] }, { header: 'Second', options: ['B'] }]);
  const c = await card(item);
  await c.cards.take(item, 'A');
  assert.equal(c.cards.step(item), 1);
  assert.equal(c.cards.inShort(item), 'Second');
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
  assert.equal(await c.cards.take(question([{ id: 'a', question: '一？' }]), '随便'), false, 'a different question has no card here');
  const item = question([{ id: 'a', question: '一？', options: [{ label: 'x' }] }, { id: 'b', question: '二？', options: [{ label: 'x' }] }]), d = await card(item); assert.equal(await d.cards.take(item, '都行'), ''); assert.equal(d.on('.look-asked-title span').textContent, '二？'); assert.match(await d.cards.take(item, '再说'), /答复已送达/); assert.deepEqual(said[0][1].answers.map(one => one.otherText), ['都行', '再说']);
  const ask = permission({ tier: 'exec' }), e = await card(ask); later(700);
  await assert.rejects(e.cards.take(ask, '好，删吧'), error => error.status === 409 && error.message.includes('不删') && error.message.includes('删掉这 2 个')); assert.deepEqual(e.did, [], 'it says first what these words will be');
  await assert.rejects(e.cards.take(ask, '好，删吧')); later(700); assert.equal(await e.cards.take(ask, '好，删吧'), zh['look.ask.toldInstead']);
  for (const what of ['', 'gone']) { const lost = permission({ tier: 'exec' }), f = await card(lost, { decide: async () => what }); later(700); await assert.rejects(f.cards.take(lost, '换个做法')); later(700); await assert.rejects(f.cards.take(lost, '换个做法'), error => error.message === zh['look.ask.notTold'], 'words that reached nobody stay in the box'); } assert.equal(e.did[0][0], 'deny'); assert.ok(e.did[0][1].message.includes('好，删吧'));
});
test('the same thing asked for several times in one thread: one yes for those that stand there', async () => {
  const both = [permission({ tier: 'edit', revertible: true }), { ...permission({ tier: 'edit', revertible: true }), id: 'other' }], done = [], c = await card(both[0], { peers: () => both, answered: one => done.push(one.id) }), all = c.on('[data-focus="peers"]');
  assert.equal(all.textContent, '允许这 2 次相同的请求'); await c.press(all); assert.deepEqual(c.did, []); assert.equal(c.key(all, 'Enter').defaultPrevented, true, 'Enter says yes to nothing'); later(700); await c.press(all); assert.deepEqual(c.did, [['allow', undefined], ['allow', undefined]], 'and nothing is noted for later ones'); assert.deepEqual(done, both.map(one => one.id));
});

test('the steward list opens the guarded card in the new look and keeps the original buttons otherwise', async () => {
  const { createStewardDecisions } = await page.load('steward-decisions.js'), html = page.document.documentElement;
  const item = { id: 'perm', sessionId: 's', type: 'permission', interventionVersion: 1, toolName: 'file_write', tier: 'edit', input: { path: 'file' }, revertible: true, detailsComplete: true, deliverable: true };
  const decisions = createStewardDecisions({ api: async () => ({ ok: true, pending: [item] }), t: inWords(zh), isStewardMode: () => true, humanizeToolName: String });
  const allow = () => page.document.querySelector('.steward-decision [data-action="allow"]');
  const risk = () => page.document.querySelector('.steward-decision-risk').textContent;
  decisions.open(); await tick(); assert.ok(allow()); assert.ok(risk().includes(zh['permission.revertible'])); decisions.close();
  html.setAttribute('data-look', 'next'); decisions.open(); await tick(); assert.ok(!allow());
  assert.ok(risk().includes(zh['look.ask.kept']) && !risk().includes(zh['permission.revertible']));
  let opened = '';
  page.document.addEventListener('ruyi:open-prompt', e => { opened = e.detail.id; }, { once: true });
  const buttons = [...page.document.querySelectorAll('.steward-decision button')];
  buttons.find(b => b.textContent === zh['promptQueue.row.details']).click(); assert.equal(opened, item.id);
  decisions.close(); html.removeAttribute('data-look');
});

test('where it stands: what the open thread asks in the talk, one after the other; the rest knocks and comes in a card', async () => {
  const { createAskSeats } = await page.load('ask-seats.js'), { questions } = await page.load('thread-say.js'), html = page.document.documentElement, $ = id => page.document.getElementById(id); page.fromIndex(); html.setAttribute('data-shell-mode', 'classic');
  const above = page.document.createElement('div'); above.className = 'look-above'; page.document.querySelector('.chat-pane .composer').append(above); let list = [];
  const state = { currentSession: { id: 's', permissionMode: 'default' }, sessions: [], config: { stewardEnabledV1: true } }, settled = [], seats = createAskSeats({ api, state, queue: () => ({ redraw: () => seats.paint(list) }), describe: () => ({}), toolName: name => name, title: item => '线程 ' + item.sessionId, engine: () => '', drafts: new Map(), canAlways: () => false, folder: () => '',
    decide: async () => 'told', lasting() {}, settle: item => { settled.push(item.id); list = list.filter(one => one !== item); seats.paint(list); }, column: () => '', open() {}, attending: () => false, errorText: String });
  const talk = () => $('messages').lastElementChild, mine = [{ ...permission(), id: 'a' }, { ...permission(), id: 'b' }], other = { ...permission(), id: 'c', sessionId: 'far' };
  html.setAttribute('data-look', 'next'); list = [...mine, other]; seats.paint(list);
  assert.equal(talk().className, 'look-asking'); assert.equal(talk().querySelectorAll('.look-asked').length, 1); assert.ok(talk().textContent.includes('后面还有 1 件在排队')); assert.equal(questions.box(), 'look.ask.insteadFiles'); assert.deepEqual(seats.viewing(), ['s']);
  assert.ok(talk().querySelector('[data-focus="peers"]'));
  await assert.rejects(questions.take('s', 'instead', clock, true), error => error.status === 409 && error.message.includes('附件'));
  mine[1].payload.input = { path: 'unrelated.txt' }; seats.paint(list);
  assert.ok(!talk().querySelector('[data-focus="peers"]'), 'same tool on different files is not the same operation');
  assert.ok(above.textContent.includes('线程 far') && !page.document.querySelector('.look-card')); seats.open(other); assert.equal(page.document.querySelector('.look-card').dataset.thread, 'far'); assert.equal(page.document.activeElement, page.document.querySelector('.look-card')); assert.deepEqual(seats.viewing(), ['s', 'far']);
  const { setLocale } = await page.load('i18n.js'), dialog = above.querySelector('.look-card');
  await setLocale('en-US');
  assert.equal(dialog.querySelector('.look-card-from').lastChild.textContent, en['look.side.shut']);
  assert.equal(dialog.querySelector('[data-answer="no"]').textContent, en['look.ask.no.delete']);
  assert.equal(dialog.querySelector('summary').textContent, en['look.ask.lasting']);
  const fold = dialog.querySelector('details'), option = dialog.querySelector('[data-focus="thread"]');
  fold.open = true; fold.ontoggle();
  option.checked = true; option.onchange();
  assert.equal(dialog.querySelector('summary').textContent, 'Auto-allow “file_delete” in this thread…');
  await setLocale('zh-CN');
  assert.ok(dialog.querySelector('details').open);
  assert.equal(dialog.querySelector('summary').textContent, '本对话自动允许「file_delete」…');
  assert.equal(dialog.querySelector('[data-focus="thread"]').checked, true);
  assert.equal(dialog.querySelector('[data-focus="always"]'), null);
  assert.equal(above.querySelector('.look-card'), dialog);
  assert.equal(dialog.querySelector('.look-card-from').lastChild.textContent, zh['look.side.shut']);
  later(700); assert.equal(seats.escape(), true); assert.equal(seats.escape(), false); assert.deepEqual(settled, [], 'Esc answers nothing'); assert.equal(page.document.activeElement.id, 'promptInput');
  talk().querySelector('[data-answer="yes"]').dispatchEvent(new page.Event('click', { detail: 0, bubbles: true }));
  await tick(); assert.deepEqual(settled, [], 'a press as the other card closes cannot allow the request underneath');
  seats.open(other); state.currentSession = { id: 'far', permissionMode: 'default' }; seats.paint(list); assert.ok(!page.document.querySelector('.look-card')); assert.equal(talk().firstChild.dataset.id, 'c', 'gone there: the card is gone, and it stands in the talk');
  const wide = page.width; page.width = 375; list = [other]; seats.paint(list); const plain = questions.box(); list = [{ ...other, payload: { ...other.payload, toolName: 'file_delete' } }]; seats.paint(list); assert.deepEqual([plain, questions.box()], ['look.ask.insteadShort', 'look.ask.insteadShort'], 'a box as narrow as a phone has room for a short sentence'); page.width = wide;
  state.currentSession.id = 's';
  const pick = { question: 'Which?', options: ['a', 'b'], allowOther: false };
  const pair = question([pick, { question: 'Why?' }]);
  list = [pair]; seats.paint(list); later(900);
  await assert.rejects(questions.take('s', 'wrong', clock), { status: 409 });
  assert.equal(questions.box(), 'look.ask.pick');
  assert.deepEqual(questions.visible('s', clock), []);
  const begun = clock;
  talk().firstChild.dispatchEvent(new page.Event('keydown', { key: '1' })); await page.wait(250);
  assert.equal(questions.box(), 'look.ask.ownOnly');
  later(900); await assert.rejects(questions.take('s', 'x'.repeat(4001), clock), { status: 409 });
  await assert.rejects(questions.take('s', 'for the previous question', begun), { status: 409 });
  await assert.rejects(questions.take('s', 'for the previous question', begun), { status: 409 });
  assert.equal(said.length, 0);
  await questions.take('s', 'reason', clock);
  assert.deepEqual(said[0][1].answers.map(row => row.answer), [['a'], ['reason']]);
  const single = question([{ question: 'More?', multiSelect: true, options: ['c', 'd'] }]);
  list = [single]; seats.paint(list); later(900);
  assert.deepEqual(questions.visible('s', clock), [single.id]);
  assert.deepEqual(questions.visible('far', clock), []);
  await assert.rejects(questions.take('s', 'with file', clock, true), error => error.status === 409 && error.message.includes('附件'));
  talk().firstChild.dispatchEvent(new page.Event('keydown', { key: '1' }));
  talk().querySelector('[data-focus="choice1"]').focus();
  const sending = questions.take('s', 'and e', clock);
  assert.ok(talk().contains(page.document.activeElement));
  seats.forget(single.id); seats.paint([]);
  await sending;
  assert.equal(page.document.activeElement.id, 'promptInput', 'the answer event can remove the focused question before the request returns');
  assert.equal(said[1][1].questionId, single.id);
  assert.deepEqual(said[1][1].answers[0].answer, ['c', 'and e']);
  const left = question([{ question: 'Still there?' }]);
  seats.paint([left]); later(900); const written = clock;
  $('appGearBtn').focus();
  later(100); seats.forget(left.id); seats.paint([]);
  assert.equal(page.document.activeElement.id, 'appGearBtn', 'removing a question leaves focus elsewhere alone');
  await assert.rejects(questions.take('s', 'late', written), { status: 409 });
  later(700); assert.equal(await questions.take('s', 'new', clock), false);
  assert.equal(said.length, 2);
  html.removeAttribute('data-look'); seats.paint([]); assert.ok(!page.document.querySelector('.look-asked, .look-card, .look-knock')); assert.equal($('messages').classList.contains('has-ask'), false); assert.equal(questions.box(), '');
});

async function composerPage(context) {
  const { createAskSeats } = await page.load('ask-seats.js'), { questions } = await page.load('thread-say.js');
  const doc = page.document, html = doc.documentElement, activeTurns = new Map();
  page.fromIndex(); html.setAttribute('data-shell-mode', 'classic'); html.setAttribute('data-look', 'next');
  page.add('div', '', 'look-above', doc.querySelector('.chat-pane .composer'));
  const field = doc.getElementById('promptInput');
  const settle = item => { seats.forget(item.id); seats.paint([]); };
  const state = { currentSession: { id: 's' } };
  const seats = createAskSeats({ api, activeTurns, state, title: item => item.sessionId,
    describe: () => ({}), folder: () => '', toolName: String, canAlways: () => false,
    queue: () => ({ redraw() {} }), column: () => '', drafts: new Map(), settle, errorText: String });
  context.after(() => { html.removeAttribute('data-look'); seats.paint([]); });
  return { seats, questions, activeTurns, field, settle, state };
}

for (const away of [true, false]) test('late answers stay protected when ' + (away ? 'settled off screen' : 'another thread also settles'), async context => {
  const { seats, state } = await composerPage(context), { sayToThread } = await page.load('thread-say.js');
  const a = question([{ question: 'Where?' }]);
  seats.paint([a]); later(900);
  const draft = { sessionId: 's', message: 'here', begun: clock };
  later(100);
  const b = { ...question([{ question: 'When?' }]), sessionId: 'b' };
  if (!away) { seats.forget(a.id); seats.paint([]); }
  state.currentSession = { id: 'b' }; seats.paint(away ? [a, b] : [b]);
  if (away) { seats.forget(a.id); seats.paint([b]); }
  seats.forget(b.id); seats.paint([]);
  state.currentSession = { id: 's' }; seats.paint([]); later(900);
  const before = page.calls.length;
  await assert.rejects(sayToThread(draft), { status: 409, message: zh['error.api.questionNotPending'] });
  assert.equal(page.calls.length, before);
  await sayToThread({ ...draft, begun: clock, message: 'new' });
  assert.equal(page.calls.at(-1).body.message, 'new');
});

test('non-interactive permission requests point to the buttons above', async context => {
  const { seats, activeTurns, questions } = await composerPage(context);
  const item = permission({ toolName: 'Bash', input: { command: 'pwd' }, tier: 'exec' });
  activeTurns.set('s', { engine: 'claude', claudeInteractive: false });
  seats.paint([item]); assert.equal(questions.box(), 'look.ask.pick');
  activeTurns.get('s').claudeInteractive = true;
  seats.paint([item]); assert.equal(questions.box(), 'look.ask.insteadBox');
});

for (const local of [true, false]) test('focus returning from a card protects the draft after ' + (local ? 'Enter' : 'remote settlement'), async context => {
  const { field, seats, settle } = await composerPage(context);
  field.value = 'private draft';
  let sends = 0;
  field.addEventListener('keydown', () => { sends++; field.value = ''; });
  const item = { ...question([{ question: 'Where?' }]), sessionId: 'other' };
  seats.paint([item]); seats.open(item); later(900);
  const box = page.document.querySelector('.look-card textarea');
  box.focus(); page.type(box, 'here');
  if (local) { page.fire(box, 'keydown', { key: 'Enter' }); await tick(); }
  else settle(item);
  assert.equal(said.length, local ? 1 : 0);
  assert.equal(page.document.activeElement, field);
  page.fire(field, 'keydown', { key: 'Enter' }); later(500); page.fire(field, 'keydown', { key: 'Enter' });
  assert.deepEqual([sends, field.value], [0, 'private draft']);
  later(200); page.fire(field, 'keydown', { key: 'Enter' }); assert.equal(sends, 1);
});

for (const ended of [false, true]) test('held Enter cannot confirm an old draft after a question ' + (ended ? 'ends' : 'arrives'), async context => {
  const { seats, questions, settle } = await composerPage(context);
  const field = page.document.getElementById(ended ? 'stewardDrawerInput' : 'promptInput');
  const { bindEnterToSubmit } = await page.load('steward-chips.js');
  const item = question([{ question: 'What?' }]), begun = clock;
  later(100); seats.paint([item]); if (ended) settle(item);
  const results = [];
  bindEnterToSubmit(field, () => questions.take('s', 'draft', begun).then(value => results.push(value), error => results.push(error.status)));
  page.fire(field, 'keydown', { key: 'Enter' }); await tick();
  assert.deepEqual(results, [409]);
  for (const ms of [500, 50, 50, 300]) { later(ms); page.fire(field, 'keydown', { key: 'Enter', repeat: true }); await tick(); }
  assert.deepEqual(results, [409]); assert.equal(said.length, 0);
  page.fire(field, 'keydown', { key: 'Enter' }); await tick();
  assert.equal(results.length, 2); assert.equal(said.length, ended ? 0 : 1);
  if (ended) assert.equal(results[1], false);
});

test('a question under the results of the thread is not answered by what is written about a result: it comes into sight, and the words wait', async context => {
  const { seats, questions } = await composerPage(context), doc = page.document, shell = doc.querySelector('.app-shell');
  const item = question([{ question: 'Which colour?' }]); seats.paint([item]); later(2000);
  const asked = doc.querySelector('#messages > .look-asking'); asked.checkVisibility = () => !shell.classList.contains('tools-open');   // css/looks/next.css: visibility, not display
  shell.classList.add('tools-open'); doc.getElementById('closeToolPaneBtn').onclick = () => shell.classList.remove('tools-open');
  const words = 'make the title larger';
  assert.deepEqual(questions.visible('s', clock), [], 'nor is its number given for a message of another box');
  await assert.rejects(questions.take('s', words, clock), { status: 409 });
  assert.equal(said.length, 0); assert.ok(!shell.classList.contains('tools-open'), 'now it is seen');
  await assert.rejects(questions.take('s', words, clock), { status: 409 }, 'a second press in the same moment'); assert.equal(said.length, 0);
  later(700); await questions.take('s', words, clock); assert.deepEqual(said.map(([, body]) => body.answers[0].answer), [[words]], 'seen, and sent again: an answer');
});

test('the repeat guard leaves line breaks, composition and the old look alone', async context => {
  await composerPage(context);
  const field = page.document.getElementById('stewardComposerInput');
  const press = extra => field.dispatchEvent(new page.Event('keydown', { key: 'Enter', repeat: true, bubbles: true, ...extra }));
  assert.equal(press(), false);
  assert.equal(press({ shiftKey: true }), true);
  assert.equal(press({ isComposing: true }), true);
  page.document.documentElement.removeAttribute('data-look');
  assert.equal(press(), true);
});

test('a non-interactive Claude turn takes text on the question card without steering', async context => {
  const { seats, activeTurns, questions, field } = await composerPage(context);
  field.value = 'draft';
  const item = question([{ question: 'Which folder?' }]);
  activeTurns.set('s', { engine: 'claude', claudeInteractive: true });
  seats.paint([item]); assert.ok(!page.document.querySelector('.look-asking textarea'));
  activeTurns.get('s').claudeInteractive = false;
  seats.paint([item]); later(900);
  const box = page.document.querySelector('.look-asking textarea');
  assert.ok(box); assert.equal(questions.box(), 'look.ask.above');
  assert.ok(!page.document.querySelector('.look-asking').textContent.includes(zh['look.ask.below']));
  page.type(box, 'reports'); page.fire(box, 'keydown', { key: 'Enter' }); await tick();
  assert.equal(said.length, 1);
  const [[url, body]] = said;
  assert.deepEqual([url, body.sessionId, body.questionId, body.answers[0].otherText], ['/api/chat/answer', 's', item.id, 'reports']);
  assert.equal(field.value, 'draft');
});
