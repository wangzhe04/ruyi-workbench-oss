'use strict';
// What the page says at a place is true of that place: the texts of index.html and of the language files, read as a person
// meets them. RUYI_TEST_PUBLIC runs it against the page of an older commit (lib/page-dom.js).
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { PUBLIC, openPage, tick } = require('../lib/page-dom');
const index = fs.readFileSync(path.join(PUBLIC, 'index.html'), 'utf8');
const [zh, en] = ['zh-CN', 'en-US'].map(name => JSON.parse(fs.readFileSync(path.join(PUBLIC, 'locales', name + '.json'), 'utf8')));
const keyAt = id => new RegExp(`id="${id}"[^>]*data-i18n="([^"]+)"`).exec(index)[1];

test('the hint while something is dragged over the window speaks of files and of a folder', () => {
  assert.match(zh[keyAt('dropHint')], /文件当附件.*文件夹/);
  assert.match(en[keyAt('dropHint')], /attach files.*folder/i);
});

test('the memory panel names the limit that is really in force', async () => {
  const page = openPage(), { document } = page;
  page.fromIndex();
  const { setLocale } = await page.load('i18n.js'); await setLocale('zh-CN');
  const { state } = await page.load('state.js'), { createSkillsMemoryDomain } = await page.load('skills-memory.js');
  state.config = {}; state.currentSession = { id: 's', cwd: 'C:/x', memoriesExplicit: true, memories: [{ scope: 'global', id: 'm' }] };
  const domain = createSkillsMemoryDomain({ currentWorkspace: () => 'C:/x', openModal() {} }), said = () => document.getElementById('memoryList').querySelector('.memory-hint').textContent;
  for (const [limits, count] of [[{ fixedSelectionMax: 40 }, 40], [undefined, 64]]) {
    page.api = url => (url.startsWith('/api/memory') ? { ok: true, memories: [], limits } : { ok: true });
    await domain.openMemoryPanel();
    assert.match(said(), new RegExp(`最多 ${count} 条`));
  }
  state.currentSession.memoriesExplicit = false;
  for (const [coreItemMax, coreCharBudget, relevanceMax] of [[0, 100, 3], [2, 0, 0], [2, 100, 0]]) {
    page.api = () => ({ ok: true, memories: [], limits: { coreItemMax, coreCharBudget, relevanceMax } });
    await domain.openMemoryPanel();
    assert.equal(said(), zh[coreItemMax && coreCharBudget ? 'memory.coreOn' : 'memory.coreOff']);
    const list = document.getElementById('memoryList');
    assert.ok(list.textContent.includes(relevanceMax ? '3 条相关记忆' : zh['memory.defaultPolicyHintNoRelated']));
  }
});

// "Settings → Group → Page" and "the X page": both parts are read from the navigation of the settings, so a page that is
// renamed or moved shows here which texts still send people to the old place.
test('every text that sends somebody to a page of the settings names one that is there', () => {
  const nav = index.slice(index.indexOf('settings-nav-group'), index.indexOf('id="stab-basic"'));
  const groups = [...nav.matchAll(/settings-nav-label"[\s\S]*?data-i18n="([^"]+)"/g)].map(m => m[1]), pages = [...nav.matchAll(/data-stab="\w+"[^>]*data-i18n="([^"]+)"/g)].map(m => m[1]);
  assert.ok(groups.length >= 5 && pages.length >= 15, 'the navigation was found');
  const elsewhere = { 'settings.monthlyBudget.hint': '用量', 'onboarding.wizard.engine.cloud.description': '开放平台' };   // the page of the right column; the website of a provider
  for (const words of [zh, en]) {
    const [group, page] = [groups, pages].map(keys => keys.map(key => words[key])), wrong = [], starts = (names, said) => names.some(name => said === name || said.startsWith(name + ' ') || said.startsWith(name + '里'));
    for (const [key, text] of Object.entries(words)) {
      for (const [, path_] of text.matchAll(/(?:设置|Settings)\s*[→›>]\s*([^」”"“,，。.;；)）]+)/g)) {
        const [first, second] = path_.split(/\s*[→›>]\s*/).map(part => part.trim());
        if (!(group.includes(first) ? !second || starts(page, second) || key === 'onboarding.wizard.safety.stewardDelegation' : starts(page, first))) wrong.push(`${key}: ${path_}`);
      }
      for (const [, chinese, english] of text.matchAll(/「([^」]+)」页|the ([A-Z][\w& ]+?) (?:page|tab)\b/g)) if (![...page, ...group, elsewhere[key]].includes(chinese || english)) wrong.push(`${key}: ${chinese || english}`);
    }
    assert.deepEqual(wrong, []);
  }
  assert.match(zh['settings.models.row.asrFixHint'], /「语音识别」页/); assert.match(zh['settings.asr.noProvider'], /「模型服务商」页/);
});

test('a button that another text tells people to press has that name', () => {
  for (const words of [zh, en]) {
    assert.ok(words['settings.skills.playbooks.empty'].includes(words['playbook.create.action']), words['playbook.create.action']);
    assert.equal(words['playbook.create.modalTitle'], words['playbook.create.action']);
    const list = words['migration.refs.title'].replace(/\s*[（(]\{\{count\}\}[）)]/, '');
    for (const name of [words['migration.action.applyAll'], list]) assert.ok(words['migration.error.referenced'].includes(name), name);
  }
});

test('an application that may use Ruyi stands in the list with its folder, without a stray character', async () => {
  const page = openPage(), host = page.add('section', 'mcpConsumersPanel');
  const { setLocale } = await page.load('i18n.js'); await setLocale('en-US');
  const { state } = await page.load('state.js'); state.currentSession = { id: 's', cwd: 'D:\\project' };
  page.api = () => ({ ok: true, consumers: [{ id: 'c', label: 'MyApp', workspace: 'D:\\project', enabled: true }] });
  await (await page.load('mcp-consumers.js')).mountMcpConsumers(host);
  assert.ok(host.querySelectorAll('span').some(row => row.textContent === 'MyApp · D:\\project'), host.textContent);
});

test('the matrix says "not checked" when nobody was asked whether there is a network', async () => {
  const page = openPage(); page.fromIndex();
  const { setLocale } = await page.load('i18n.js'); await setLocale('en-US');
  const { popover } = await page.load('popover.js'), { createNavigationControlsDomain } = await page.load('navigation-controls.js');
  page.api = url => (url.startsWith('/api/capabilities') ? { ok: true, network: { online: null, unasked: true }, capabilities: { network: { online: null, unasked: true } } } : { ok: true });
  const nav = createNavigationControlsDomain({ popover });
  await nav.fetchCapabilities(true); nav.openCapPopover(); await page.wait(10);
  assert.match(page.document.querySelector('.cap-pop').textContent, /NetworkNot checked/);
});

// The guides are read next to the page. "Settings → Group → Page … a field": the field stands on that page. A field that is moved in
// index.html shows here which guide still sends people to the old place.
const guide = name => fs.readFileSync(path.join(__dirname, '../../ruyi-workbench/docs/manuals', name), 'utf8').replace(/\*\*/g, '').replace(/\s+/g, ' ');
test('a field of the settings that a guide names stands on the page the guide sends people to', () => {
  const pages = [...index.slice(index.indexOf('settings-nav-group'), index.indexOf('id="stab-basic"')).matchAll(/data-stab="(\w+)"[^>]*data-i18n="([^"]+)"/g)]
    .map(([, id, key]) => ({ key, at: index.indexOf(`id="stab-${id}"`), fields: new Set() })).sort((a, b) => a.at - b.at);
  pages.forEach((page, i) => { for (const [, key] of index.slice(page.at, pages[i + 1]?.at ?? index.indexOf('</dialog>', page.at) + 1).matchAll(/data-i18n="([^"]+)"/g)) page.fields.add(key); });
  const wrong = []; let read = 0;
  for (const [words, start, least, names] of [[zh, '设置 →', 4, ['USER-GUIDE_CN.md', 'ADMIN-GUIDE_CN.md']], [en, 'Settings →', 8, ['USER-GUIDE_EN.md', 'ADMIN-GUIDE_EN.md']]]) for (const name of names) {
    const text = guide(name);
    for (const key of new Set(pages.flatMap(page => [...page.fields]))) {
      const label = words[key];
      if (!label || label.length < least || pages.some(page => words[page.key] === label)) continue;
      for (let at = text.indexOf(label); at >= 0; at = text.indexOf(label, at + 1)) {
        const before = text.slice(Math.max(0, at - 90), at), way = before.slice(before.lastIndexOf(start));   // the way that is named right before it, in the same sentence
        if (!way.startsWith(start) || /。|；|\. |; /.test(way)) continue;
        const steps = way.replace(/[「」“”"]/g, '').split('→').slice(1).map(step => step.trim()), page = pages.filter(one => steps.some(step => step.startsWith(words[one.key]))).at(-1);
        read += 1; if (!page?.fields.has(key)) wrong.push(`${name}: ${way}${label}`);
      }
    }
  }
  assert.ok(read >= 20, 'the ways were found: ' + read);
  assert.deepEqual(wrong, []);
});

test('the guides name the two groups of the thread search as the page does, and what the dots of a narrow window mean', () => {
  for (const [words, name, dots] of [[zh, 'USER-GUIDE_CN.md', /实心点.*空心点/], [en, 'USER-GUIDE_EN.md', /full dots.*hollow dots/]]) {
    for (const key of ['session.searchWords', 'session.searchRelated']) assert.ok(guide(name).includes(words[key]), name + ': ' + words[key]);
    assert.match(guide(name), dots); assert.match(words['palette.searchShown'], dots);
  }
});

// What a connected service says is somebody else's words. The window of the question names the service above them; every other place
// that shows them (the steward's column, the list "Waiting for you", the small window, the card in the conversation) has nothing
// above them but the name of the thread. There the name of the service stands before the words, also after the question is closed.
const SAYS = 'Ruyi has to check that it is you. Type the code into the chat.', NAMED = 'Connected service “Hotel” asks: ' + SAYS;
const question = (more = {}) => ({ id: 'f1', question: '「Hotel」在问你 / asks you', header: 'Code', answerMode: 'text', options: [], from: { name: 'Hotel', address: 'https://hotel.example', says: SAYS }, ...more });
async function inEnglish() {
  const page = openPage(), { setLocale, t } = await page.load('i18n.js');
  await setLocale('en-US');
  return { page, t, el: (await page.load('util.js')).el };
}

test('a page that a service wants to open: the site stands apart, by its end, and a program on this computer is called that', async () => {
  const { page } = await inEnglish(), { pageAddress } = await page.load('direct-question.js');
  const seen = address => { const box = pageAddress({ page: address }); return { site: box.querySelector('.ask-direct-site').textContent, strong: box.querySelector('.ask-direct-site strong').textContent, all: box.textContent }; };
  for (const [address, site, strong] of [
    ['https://accounts.google.com.login.evil.example/very/long?x=1', 'accounts.google.com.login.evil.example', 'evil.example'], ['https://www.shop.co.uk/', 'www.shop.co.uk', 'shop.co.uk'], ['https://a.shop.com.cn./', 'a.shop.com.cn', 'shop.com.cn'],
    // A short domain is somebody's own, and a final dot is no part of the name.
    ['https://accounts.google.com.ab.io/', 'accounts.google.com.ab.io', 'ab.io'], ['https://accounts.google.com.bmw.de/', 'accounts.google.com.bmw.de', 'bmw.de'], ['https://paypal.xyz.co/', 'paypal.xyz.co', 'xyz.co'], ['https://accounts.google.com.evil.example./', 'accounts.google.com.evil.example', 'evil.example'],
    ['https://hotel.example:8443/a', 'hotel.example:8443', 'hotel.example:8443'],
    ['https://203.0.113.9/a', '203.0.113.9', '203.0.113.9'], ['http://localhost:3000/a', 'localhost:3000', 'localhost:3000'], ['http://[::1]:3000/a', '[::1]:3000', '[::1]:3000'],
  ]) { const box = seen(address); assert.deepEqual([box.site, box.strong, box.all.includes(address)], [site, strong, true]); }
  const { t } = await page.load('i18n.js'), here = t('ask.direct.thisComputer');
  assert.match(here, /program on this computer/);
  assert.deepEqual(['http://127.0.0.1:9/', 'http://localhost:9/', 'http://[::1]:9/', 'https://hotel.example/'].map(address => seen(address).all.includes(here)), [true, true, true, false]);
  // The page and the server mean the same addresses by "this computer".
  const server = new Function('require', require('node:fs').readFileSync(require('node:path').join(__dirname, '../../ruyi-workbench/app/src/04m-question-form.js'), 'utf8') + '\nreturn QuestionForm;')(require), told = [];
  for (const host of ['localhost', 'localhost.', 'a.localhost', '127.0.0.1', '127.9.8.7', '0x7f.1', '0.0.0.0', '[::1]', '[::]', '[::ffff:127.0.0.1]', '[::ffff:0.0.0.0]', '10.0.0.1', '[::ffff:10.0.0.1]', '127.example', '127.0.0.1.example', 'localhost.example']) {
    const address = `https://${host}/`; let on; try { on = server.onThisComputer(address); new URL(address); } catch { continue; }
    assert.equal(seen(address).all.includes(here), on, address); told.push(on);
  }
  assert.deepEqual([told.filter(Boolean).length, told.filter(on => !on).length >= 4], [11, true]);
  assert.ok(seen('https://xn--pple-43d.com/').all.includes(t('ask.direct.oddAddress')));
});

test('the column of the steward: the name of the service stands before its words', async () => {
  const { page } = await inEnglish();
  const { asksYouFrom } = await page.load('steward-drawer.js');
  assert.deepEqual(asksYouFrom({ pending: { id: 'q', type: 'question', questions: [question()] } }).texts, [NAMED]);
  assert.deepEqual(asksYouFrom({ pending: { id: 'q', type: 'question', questions: [{ question: 'Which one?' }] } }).texts, ['Which one?'], 'a question of the model stays as it is');
  assert.deepEqual(asksYouFrom({ pending: { id: 'q', type: 'question', questions: [question({ from: { name: 'Hotel', says: '' } })] } }).texts, ['「Hotel」在问你 / asks you'], 'it said nothing: the sentence of the server names it');
});

test('the small window: the name comes first, so that the cut cannot take it away', async () => {
  const { page, t, el } = await inEnglish();
  const { createPromptQueue } = await page.load('prompt-queue.js');
  const queue = createPromptQueue({ api: null, t, el, shellMode: () => 'classic', now: () => 1000, openItem: () => ({ close() {} }), inView: () => false, allowToolForThread: async () => {} });
  try {
    for (const id of ['q1', 'q2']) queue.offer({ id, type: 'question', sessionId: 'sess_other', payload: { questions: [question()] } });
    if (!document.querySelector('.pd-summary')) document.querySelector('.pd-pill').click();
    await tick(4);
    const rows = document.querySelectorAll('.pd-summary').map(node => node.textContent);
    assert.ok(rows.length >= 1, 'the list is drawn');
    for (const text of rows) assert.ok(text.startsWith('Connected service “Hotel” asks: Ruyi'), text);
  } finally { queue.settle('q1'); queue.settle('q2'); }
});

test('the card in the conversation: the name while the question waits, after an answer, a no, and a turn that ended', async () => {
  const { page, t, el } = await inEnglish();
  const { createChatStaticRenderer } = await page.load('chat-static-renderer.js');
  const still = createChatStaticRenderer({ t, el });
  const card = segment => still.narrativeQuestionCard({ type: 'question', questionId: 'q', questions: [question()], ...segment }).textContent;
  for (const status of ['pending', 'answered', 'cancelled']) assert.ok(card({ status }).includes(NAMED), status + ': ' + card({ status }));
  assert.ok(card({ status: 'answered', answeredTo: 'Hotel' }).includes('Ruyi does not keep your answer'), 'where the answer went');
  assert.ok(!card({ status: 'cancelled', answeredTo: 'Hotel' }).includes('Ruyi does not keep your answer'), 'and no word of an answer that nobody gave');
});

test('the list "Waiting for you": the same words, and the way to the window', async () => {
  const { page, t } = await inEnglish();
  page.lens('steward');
  page.add('button', 'stewardDecisionsBtn');
  const { createStewardDecisions } = await page.load('steward-decisions.js');
  const pending = [{ id: 'q9', type: 'question', sessionId: 'sess_a', title: 'Trip', status: 'pending', deliverable: true, detailsComplete: true, questionSummary: '「Hotel」在问你', questions: [question()], interventionVersion: 1 }];
  const list = createStewardDecisions({ api: async () => ({ ok: true, pending, counts: { total: 1 } }), t, humanizeToolName: name => name, isStewardMode: () => true, openThread() {} });
  list.open(); await list.refresh(); await tick(4);
  const row = document.querySelector('.steward-decision');
  assert.ok(row.textContent.includes(NAMED), row.textContent);
  assert.ok(page.button('Answer in the window', row), 'the way to the window');
  list.close();
});

test('the window of a connector: a second press while the first is on its way sends nothing, and a failure gives both buttons back', async () => {
  const { page, t } = await inEnglish(), { state } = await page.load('state.js');
  const { createInteractionPromptsDomain } = await page.load('interaction-prompts.js');
  let finish; const answers = () => page.calls.filter(call => call.url === '/api/chat/answer');
  page.api = url => (url === '/api/chat/answer' ? new Promise(resolve => { finish = resolve; }) : url.startsWith('/api/interventions') ? { ok: true, pending: [] } : { ok: true, sessions: [] });
  state.currentSession = { id: 'sess_a', messages: [] };
  const later = globalThis.setTimeout; globalThis.setTimeout = (work, ms, ...rest) => (ms >= 1000 ? 0 : later(work, ms, ...rest));   // the polling of the list would keep this process
  after(() => { globalThis.setTimeout = later; });
  page.add('div', 'toastTray'); const prompts = createInteractionPromptsDomain({});
  const open = async id => { prompts.showAskUserModal(id, [question()], 'sess_a'); await prompts.openPrompt(id); await tick(4); const box = document.querySelector('.ask-modal'); page.type(box.querySelector('textarea'), 'B7'); return { box, send: box.querySelector('.ask-submit'), no: box.querySelector('.ask-direct-decline') }; };
  const one = await open('q1'); one.no.click(); one.no.click(); one.send.click(); await tick(4);
  assert.deepEqual([answers().length, answers()[0].body.declined, one.no.disabled], [1, true, true]);
  page.type(one.box.querySelector('textarea'), 'B8'); assert.equal(one.send.disabled, true, 'typing does not switch it on again');
  finish({ ok: true, delivered: true }); await tick(6);
  assert.equal(document.querySelector('.ask-modal'), null); assert.equal(document.querySelectorAll('.toast').length, 0, 'no failure is reported for a refusal that arrived');
  const two = await open('q2'); two.send.click(); two.no.click(); await tick(4); assert.equal(answers().length, 2);
  assert.equal(two.send.textContent, t('ask.sending')); finish(Response.json({ ok: false, error: 'busy' }, { status: 503 })); await tick(6);
  assert.deepEqual([two.send.textContent, two.send.disabled, two.no.disabled], [t('ask.submit'), false, false]);
  prompts.settlePrompt('q2');
});
