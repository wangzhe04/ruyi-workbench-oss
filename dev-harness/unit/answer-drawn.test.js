'use strict';
// What a person sees of an answer: words in angle brackets, numbered steps, done and open items, a step that was stopped.
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { answerPage } = require('../lib/answer-page');

let page;
before(async () => { page = await answerPage(); });
const chat = text => page.renderMarkdown(text, { conversation: true });
const said = text => page.shown(chat(text)).trim();

test('words in angle brackets are part of the answer', () => {
  assert.equal(said('用法: robocopy <source> <target> /MIR，再把 <your-api-key> 换掉。'), '用法: robocopy <source> <target> /MIR，再把 <your-api-key> 换掉。');
  assert.equal(said('一个 List<String> 与 Map<String, List<Int>>'), '一个 List<String> 与 Map<String, List<Int>>');
  assert.equal(said('- <source>\n- <title>'), '<source>\n<title>');
  assert.equal(said('| 名 | 值 |\n|--|--|\n| <name> | 1 |').includes('<name>'), true);
  assert.equal(said('<pre>\ncopy <source>\n</pre>'), 'copy <source>', 'also inside a block that is written in HTML');
});

test('a line that begins with such a word is drawn like every other line', () => {
  assert.equal(chat('<source> 是 **源**文件夹\n<target> 是目标'), '<p>&lt;source&gt; 是 <strong>源</strong>文件夹<br>&lt;target&gt; 是目标</p>\n');
});

test('an answer that names <title>, <textarea>, <style> or <script> goes on after the word', () => {
  for (const name of ['title', 'textarea', 'style', 'script']) {
    const html = chat(`把 <${name}> 改掉。\n\n然后 **重启**。`);
    assert.equal(page.shown(html).trim(), `把 <${name}> 改掉。\n然后 重启。`);
    assert.match(html, /<strong>重启<\/strong>/);
  }
});

test('real formatting stays formatting, and nothing gets past the cleaning', () => {
  assert.equal(chat('H<sub>2</sub>O <b>粗</b><br>x'), '<p>H2O <b>粗</b><br>x</p>\n');
  assert.equal(said('<details><summary>更多</summary>\n\n里面\n\n</details>').replace(/\s+/g, ' '), '更多 里面');
  assert.equal(said('想好了</think> 结论'), '想好了 结论', 'a thinking mark that a model lets slip is not shown, as before');
  assert.equal(said('<https://a.example> `<x>` &lt;y&gt;'), 'https://a.example <x> <y>');
  for (const attack of ['<img src=x onerror=alert(1)>', '<script>alert(1)</script>', '<svg onload=alert(1)>', 'a <iframe src="//x.example"></iframe>', '<div class="modal-backdrop"><style>*{}</style></div>', '<form action="//x.example"><input name=p></form>', '<x y="<img src=x onerror=alert(1)>">']) {
    const drawn = page.drawn(chat(attack));
    assert.deepEqual(drawn.all().filter(node => /^(SCRIPT|SVG|IFRAME|STYLE|FORM|INPUT|TEXTAREA)$/.test(node.tagName) || node.attributes.some(row => /^on|^style$/.test(row.name))), [], attack);
    assert.equal(drawn.querySelectorAll('.modal-backdrop').length, 0, attack);
  }
});

test('every tag that the cleaning lets through is still taken as a tag', () => {
  const source = fs.readFileSync(path.join(__dirname, '../../ruyi-workbench/app/public/js/chat-render-primitives.js'), 'utf8');
  const allowed = [.../const ALLOWED_TAGS = new Set\(\[([^\]]+)\]\)/.exec(source)[1].matchAll(/'(\w+)'/g)].map(m => m[1].toLowerCase());
  assert.ok(allowed.length > 25);
  assert.deepEqual(allowed.filter(name => chat(`x <${name}>`).includes('&lt;')), []);
});

test('files and the manual, which are written in HTML in places, are drawn as before', () => {
  assert.equal(page.shown(page.renderMarkdown('<section>\n\n文字\n\n</section>')).trim(), '文字');
});

test('Copy on a code block draws the answer once more and finds the same blocks', () => {
  const answer = '<title> 那一行改成：\n```\none\n```\n\n再看：\n\n```\ntwo\n```', blocks = root => root.querySelectorAll('pre > code').map(node => node.textContent);
  const again = page.document.createElement('template');
  page.renderMarkdownInto(again, answer);
  assert.deepEqual(blocks(page.drawn(chat(answer))), ['one\n', 'two\n']);
  assert.deepEqual(blocks(again.content), ['one\n', 'two\n']);
});

test('steps with a code block between them keep their numbers', () => {
  const lists = page.drawn(chat('1. 停服务\n\n```\nstop\n```\n\n2. 拷文件\n\n```\ncopy\n```\n\n3. 启动')).querySelectorAll('ol');
  assert.deepEqual(lists.map(list => list.getAttribute('start')), [null, '2', '3']);
  assert.equal(chat('<ol start="x"><li>a</li></ol><ul start="3"><li>a</li></ul>'), '<ol><li>a</li></ol><ul><li>a</li></ul>');
});

test('done and open items of a check list look different', () => {
  for (const opts of [{ conversation: true }, undefined]) assert.equal(page.shown(page.renderMarkdown('- [x] 备份\n- [ ] 恢复', opts)).trim(), '☑ 备份\n☐ 恢复');
});

test('a step that Stop broke off is "stopped" when the thread is opened again, in the card and in the list of steps', () => {
  const tool = (n, more) => ({ id: 't' + n, name: 'Bash', input: { command: 'step ' + n }, ...more }), text = id => ({ id, type: 'text', text: id });
  const step = (n, status, batchId = 'b' + n) => ({ id: 's' + n, type: 'tool', toolCallId: 't' + n, name: 'Bash', batchId, status });
  const draw = (toolCalls, segments) => {
    const row = page.renderStaticMessage({ role: 'assistant', source: 'aborted', turnSeq: 4, content: 'text', toolCalls, segments }, 'k', 's', {});
    return { row, cards: row.querySelectorAll('.tool-card').map(card => [card.querySelector('.tc-status').textContent, card.querySelector('.tc-statusbar').className]), index: row.querySelectorAll('.turn-record-tool-status').map(node => [node.textContent, node.className]) };
  };
  const done = { result: 'ok' }, DONE = ['完成', 'tc-statusbar ok'], STOPPED = ['已停止', 'tc-statusbar err'];
  const long = draw([tool(1, done), tool(2, done), tool(3, done), tool(4)], [step(1, 'done'), text('a'), step(2, 'done'), text('b'), step(3, 'done'), text('c'), step(4, 'cancelled')]);
  assert.deepEqual(long.cards, [DONE, DONE, DONE, STOPPED]);
  assert.deepEqual(long.index.map(row => row[0]), ['完成', '完成', '完成', '已停止']);
  assert.match(long.index[3][1], /\berr\b/);
  assert.ok(!long.row.textContent.includes(page.t('chat.waitingResult')), 'nobody waits for a result any more');
  assert.ok(!long.row.textContent.includes(page.t('chat.toolResultMissing')), 'this is the record: reading the thread again brings no other');
  assert.equal(long.row.querySelectorAll('.tc-detail').at(-1).querySelectorAll('pre').at(-1).textContent, page.t('chat.stoppedByYou'));
  // Two steps in one go, the second one was stopped: it is not folded away under "N steps completed".
  const pair = draw([tool(1, done), tool(2)], [step(1, 'done', 'b'), step(2, 'cancelled', 'b')]);
  assert.deepEqual(pair.cards, [DONE, STOPPED]);
  assert.equal(pair.row.querySelectorAll('.tool-group').length, 0);
  // While the turn runs, and when the result did arrive, nothing changes.
  assert.deepEqual(draw([tool(1), tool(2, done)], [step(1, 'running'), text('a'), step(2, 'cancelled')]).cards, [['运行中…', 'tc-statusbar running'], DONE]);
});

test('a turn that protection stopped, before it began or half way: the reason stands there, also for a code without a sentence of its own', async () => {
  const { privacyFailure } = await page.load('privacy-failure.js'), { errorCard } = (await page.load('session-experience.js')).createSessionExperienceDomain({ privacyFailure });
  const own = await answerPage({ privacyFailure, errorCard }), first = '这一回合没有开始。', half = '第一张图里是一棵树。';
  const drawn = (text, code, more) => own.renderStaticMessage({ role: 'assistant', content: text, source: 'fallback', turnSeq: 1, segments: [{ id: 'segment-1', type: 'text', text }, { id: 'segment-2', type: 'error', text: code, errorClass: '', code }], ...more }, 1);
  for (const [text, more] of [[first, {}], [half, { source: 'provider' }]]) for (const code of ['privacy.image_pixel_limit', 'privacy.image_busy', 'privacy.some_new_code']) {
    const row = drawn(text, code, more), card = row.querySelector('.error-card');
    assert.ok(row.textContent.includes(text)); assert.equal(card?.querySelector('.error-card-next').textContent, '[privacy.failure.other]', code + ' after: ' + text);
    assert.equal(card.querySelector('details .error-card-raw').textContent, code, 'the code is among the details, not in the sentence');
    assert.equal(card.textContent.split(code).length, 2);
  }
  assert.equal(drawn(half, 'privacy.image_expired').querySelector('.error-card-next').textContent, '[privacy.failure.imageExpired]', 'one with a sentence keeps it');
  assert.match(drawn(first, 'the address is gone').textContent, /the address is gone/, 'words are shown as they are'); assert.match(drawn(first, 'see privacy.image_busy').textContent, /see privacy\.image_busy/);
  // While the turn is still on the screen, the same card.
  const main = new own.document.body.constructor('div'), { createChatStreamRuntime } = await page.load('chat-stream-runtime.js');
  createChatStreamRuntime({ el: own.el, state: own.state, privacyFailure, errorCard, maybeScrollToBottom() {} }).followed.handleStreamLine(JSON.stringify({ type: 'error', error: 'privacy.image_busy' }), null, main, 'sess_live');
  assert.equal(main.querySelector('.error-card-next')?.textContent, '[privacy.failure.other]');
  for (const lang of ['zh-CN', 'en-US']) assert.ok(JSON.parse(fs.readFileSync(path.join(__dirname, '../../ruyi-workbench/app/public/locales', lang + '.json'), 'utf8'))['privacy.failure.other']);
});

// 3.4: a file that this thread stored may be gone, because the command of another thread wrote it too (06g, noteInFolder in 11).
test('a line about a file that two threads wrote stands in the conversation in the words of the page; other receipts stay out', async () => {
  const { visibleSessionMessageEntries } = await page.load('turn-narrative.js'), note = { role: 'system', content: '[文件提醒，不是用户的要求] …\nc.txt: stored in this conversation', backgroundJobId: 'folder-note:1', folderNote: { files: ['c.txt'], more: 2, byThis: false } };
  const shown = visibleSessionMessageEntries([{ role: 'system', content: '[后台任务 succeeded]', backgroundJobId: 'j1' }, note, { role: 'user', content: 'x' }]); assert.deepEqual(shown.map(row => row.index), [1, 2]);
  const row = page.renderStaticMessage(note, 'k', 's', {}); assert.match(row.textContent, /⚠ 这里存过的 c\.txt，另外还有 2 个，另一条线程或代理的命令也在写/); assert.doesNotMatch(row.textContent, /stored in|不是用户的要求/);
  assert.match(page.renderStaticMessage({ ...note, folderNote: { files: ['d.txt'], byThis: true } }, 'k', 's', {}).textContent, /这条命令跑着的时候，d\.txt 被改过.*别的线程或代理也存过/);
});
