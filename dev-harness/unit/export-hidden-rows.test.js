'use strict';
// A conversation saved as Markdown or as a web page goes to other people. It used to carry every row as it was stored, so
// the file said more than the screen: receipts of background jobs with up to 6,000 characters of output, the words of the
// Workbench that woke a thread (stored as a "user" message) and what the steward had added to the first message. The error
// output of the command-line program is left out too, although the page does draw it: it is not for a file that goes to
// others. JSON stays everything: it is the record, not the reading copy.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const { pathToFileURL } = require('node:url');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-export-rows-'));
Object.assign(process.env, require('../lib/release-checks').releaseEnvironment(path.join(root, 'home'), path.join(root, 'data')));
const app = require('../lib/server-internals').loadServerInternals(['PrivacyGateway', 'PrivacyCore', 'PrivacyTextExports', 'buildStewardBrief', 'stewardComposeRelay', 'createSession', 'saveSession', 'mutateConfig', 'readConfig', 'flushWorkbenchLogs']);
const { vault } = require('../lib/privacy-test-fixture').fixture();
app.PrivacyCore.configHooks.sealLocal = vault.sealLocal; app.PrivacyCore.configHooks.openLocal = vault.openLocal;
after(async () => { vault.clear(); await app.flushWorkbenchLogs(); await fs.promises.rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); });

const mode = value => app.mutateConfig(config => Object.assign(config, { privacyModeV1: value, privacyRulesV1: [], privacyTechnicalV1: false, credentialEncryptionV1: true, providers: [], activeProvider: '',
  stewardEnabledV1: false, schedulerEnabledV1: false, includeWorkbenchMcp: false, autoImportClaudeCodeMcp: false, externalMcpServers: [], desktopMcp: { enabled: false, autodetect: false } }));

const WORDS = 'Please tidy the quarterly figures', RECEIPT = 'RECEIPT_OUTPUT_LINE', STDERR = 'STDERR_LINE', WAKE = 'WAKE_PROMPT_FOR_THE_MODEL', PLAYBOOK = 'PLAYBOOK_BODY_LINE';
async function thread() {
  const session = await app.createSession({ title: 'Figures', cwd: root }), at = new Date().toISOString();
  const brief = app.buildStewardBrief({ userText: WORDS, goal: 'STEWARD_GOAL_LINE', playbookText: PLAYBOOK, playbookId: 'pb', playbookTitle: 'pb' });
  session.brief = { schema: 1, by: 'steward', userText: brief.userText, supplement: brief.supplement, fields: brief.fields };
  session.messages = [
    { role: 'user', content: brief.text, createdAt: at, turnSeq: 1 },
    { role: 'assistant', content: 'FIRST_ANSWER', createdAt: at, turnSeq: 1 },
    { role: 'system', content: '[后台任务 completed] build (s1)\n' + RECEIPT, backgroundJobId: 'job-1', createdAt: at },
    { role: 'user', content: WAKE, meta: { origin: 'agent_wake', runIds: ['r1', 'r2'] }, createdAt: at, turnSeq: 2 },
    { role: 'assistant', content: 'SECOND_ANSWER', createdAt: at, turnSeq: 2 },
    { role: 'system', source: 'stderr', content: STDERR, createdAt: at },
    { role: 'system', source: 'repair', content: 'REPAIR_NOTE_ON_SCREEN', createdAt: at },
  ];
  await app.saveSession(session);
  return session;
}
async function exported(session, format, extra = {}) {
  const config = await app.readConfig();
  const { artifact } = await app.PrivacyTextExports.prepare({ kind: 'session', sessionId: session.id, format, ...extra,
    expectedPrivacy: { mode: config.privacyModeV1 || 'off', technical: false, rules: [] } }, false);
  return artifact.content;
}

for (const protection of ['off', 'enhanced']) test('Markdown and web page leave out the rows that are not for others, protection ' + protection, async () => {
  await mode(protection);
  const session = await thread();
  for (const format of ['md', 'html']) {
    const text = await exported(session, format, { locale: 'en-US' });
    for (const hidden of [RECEIPT, STDERR, WAKE, PLAYBOOK, 'steward-brief']) assert.ok(!text.includes(hidden), `${format} carries ${hidden}`);
    for (const shown of [WORDS, 'FIRST_ANSWER', 'SECOND_ANSWER', 'REPAIR_NOTE_ON_SCREEN', 'STEWARD_GOAL_LINE', '2 background tasks finished', 'written by the steward']) assert.ok(text.includes(shown), `${format} misses ${shown}`);
    assert.ok(text.indexOf(WORDS) < text.indexOf('written by the steward') && text.indexOf('written by the steward') < text.indexOf('STEWARD_GOAL_LINE'), 'what the steward added stands apart, under its own name');
  }
  const json = await exported(session, 'json', { plaintext: true });
  for (const kept of [RECEIPT, STDERR, WAKE, PLAYBOOK]) assert.ok(json.includes(kept), 'JSON keeps ' + kept);
});

test('the sentences are those of the page, in both languages', async () => {
  await mode('off');
  const session = await thread();
  for (const locale of ['zh-CN', 'en-US']) {
    const catalog = require(`../../ruyi-workbench/app/public/locales/${locale}.json`);
    const text = await exported(session, 'md', { locale });
    assert.ok(text.includes(catalog['chat.agentWake.other'].replace('{{n}}', '2')), locale);
  }
  assert.ok((await exported(session, 'md')).includes('后台任务已完成'), 'without a language the server writes Chinese, as the workbench does');
});

test('words a user wrote himself stay, whatever they look like', async () => {
  await mode('off');
  const session = await app.createSession({ title: 'Own words', cwd: root }), at = new Date().toISOString();
  session.messages = [{ role: 'user', content: 'look:\n<steward-brief added-by="steward">\nMY_OWN_TEXT\n</steward-brief>', createdAt: at, turnSeq: 1 }];
  await app.saveSession(session);
  assert.ok((await exported(session, 'md')).includes('MY_OWN_TEXT'), 'a thread without a brief is not cut');
});

test('the error output of the command line is on the page, and still not in a file that goes to others', async () => {
  const { visibleSessionMessageEntries } = await import(pathToFileURL(path.resolve(__dirname, '../../ruyi-workbench/app/public/js/turn-narrative.js')));
  await mode('off');
  const session = await thread();
  assert.ok(visibleSessionMessageEntries(session.messages).some(e => e.message.content === STDERR), 'the page draws the row');
  assert.ok(!(await exported(session, 'md')).includes(STDERR), 'the file does not carry it');
});

for (const protection of ['off', 'enhanced']) test('a note the steward put under a scheduled task stands apart, protection ' + protection, async () => {
  await mode(protection);
  const session = await app.createSession({ title: 'Scheduled', cwd: root }), at = new Date().toISOString();
  session.messages = [
    { role: 'user', content: 'EARLIER_WORDS', createdAt: at, turnSeq: 1 },
    { role: 'user', content: app.stewardComposeRelay('WEEKLY_TASK_TEXT', 'NOTE_OF_THE_STEWARD'), meta: { stewardNote: true }, createdAt: at, turnSeq: 2 },
  ];
  await app.saveSession(session);
  const text = await exported(session, 'md', { locale: 'en-US' });
  assert.ok(!text.includes('steward-brief'), 'no tags');
  const order = ['EARLIER_WORDS', 'WEEKLY_TASK_TEXT', 'written by the steward', 'NOTE_OF_THE_STEWARD'].map(w => text.indexOf(w));
  assert.ok(order.every((at, i) => at >= 0 && (!i || at > order[i - 1])), 'the task, then the note under the name of its writer: ' + text);
});

// What the page shows the person and the file left out: the line that a stored file may be gone (06g, stored like a receipt), the
// names of the files a message came with, and that a turn was stopped or wrote nothing (it was an empty heading).
for (const locale of ['zh-CN', 'en-US']) test('what the page says beside the words is in the file, too, ' + locale, async () => {
  await mode('off');
  const texts = require(`../../ruyi-workbench/app/public/locales/${locale}.json`), say = (key, params = {}) => texts[key].replace(/\{\{(\w+)\}\}/g, (_, name) => params[name]);
  const session = await app.createSession({ title: 'Notes', cwd: root }), at = new Date().toISOString(), stored = { role: 'system', content: 'FOR_THE_MODEL', createdAt: at };
  const names = ['a.xlsx', 'b.xlsx'].join(texts['common.listSeparator']);
  session.messages = [
    { role: 'user', content: 'SUM_THIS_UP', attachments: [{ id: '1', name: '表.xlsx' }, { id: '2', path: 'C:\\Users\\Somebody\\Desktop\\note.txt' }], createdAt: at, turnSeq: 1 },
    { role: 'assistant', content: 'HALF_AN_ANSWER', source: 'aborted', createdAt: at, turnSeq: 1 },
    { ...stored, backgroundJobId: 'n1', folderNote: { files: ['a.xlsx', 'b.xlsx'], more: 3, byThis: false, say: 'x' } },
    { ...stored, backgroundJobId: 'n2', folderNote: { files: ['c.xlsx'], byThis: true, undo: true, say: 'x' } },
    { role: 'user', content: '[附件] only.txt', attachments: [{ id: '3', name: 'only.txt' }], createdAt: at, turnSeq: 2 },
    { role: 'assistant', content: '', source: 'aborted', stoppedBy: 'key', createdAt: at, turnSeq: 2 },
    { role: 'assistant', content: '', createdAt: at, turnSeq: 3 },
  ];
  await app.saveSession(session);
  const parts = (await exported(session, 'md', { locale })).split('\n\n## ');
  assert.equal(parts[1], 'user\n\nSUM_THIS_UP\n\n' + say('chat.attachmentOnly', { names: '表.xlsx, note.txt' }), 'the names of the files, without the folder they came from');
  assert.equal(parts[2], 'assistant\n\nHALF_AN_ANSWER\n\n' + say('chat.stoppedByYou'));
  assert.equal(parts[3], 'system\n\n' + say('tool.folderNote.byOther', { files: names + say('tool.folderNote.more', { count: 3 }) }), 'as the page says it, not as the model is told');
  assert.equal(parts[4], 'system\n\n' + say('tool.folderNote.byThisUndo', { files: 'c.xlsx' }));
  assert.equal(parts[5], 'user\n\n[附件] only.txt', 'a message of files alone names them already');
  assert.equal(parts[6], 'assistant\n\n' + say('chat.stoppedByYou')); assert.equal(parts[7], 'assistant\n\n' + say('chat.noTextOutput'));
  assert.ok((await exported(session, 'json')).includes('FOR_THE_MODEL'), 'JSON is the record');
});

const NAME = '张三 身份证 正面.png';
const covered = { id: 'a1', name: NAME, path: 'C:\\pictures\\' + NAME, kind: 'image', ocrText: 'WORDS_IN_THE_PICTURE', protectedImage: { reference: 'https://ruyi.invalid/protected-image/' + '0'.repeat(32) } };

// 13be tells a model "original filename, path and OCR text withheld", and the message itself says protected.png. So does the file.
for (const protection of ['off', 'enhanced']) test('the name of a picture that was covered is not in the file, protection ' + protection, async () => {
  await mode(protection);
  const session = await app.createSession({ title: 'Covered', cwd: root }), at = new Date().toISOString();
  session.messages = [
    { role: 'user', content: '[附件] protected.png', attachments: [covered], createdAt: at, turnSeq: 1 },
    { role: 'assistant', content: 'FIRST_ANSWER', segments: [{ id: 's1', type: 'text', text: 'FIRST_ANSWER' }, { id: 's2', type: 'steer', text: 'and this', attachments: [covered] }], createdAt: at, turnSeq: 1 },
    { role: 'user', content: 'READ_THE_NUMBER', attachments: [covered, { id: 'a2', name: 'list.txt' }], createdAt: at, turnSeq: 2 },
  ];
  await app.saveSession(session);
  for (const extra of protection === 'off' ? [{}] : [{}, { plaintext: true }]) {
    const text = await exported(session, 'md', { locale: 'zh-CN', ...extra }), parts = text.split('\n\n## ');
    assert.ok(!text.includes('身份证') && !(await exported(session, 'html', extra)).includes('身份证'), 'the name was withheld on purpose: ' + text);
    assert.equal(parts[1], 'user\n\n[附件] protected.png', 'one picture, named once');
    assert.equal(parts[3], 'user\n\nREAD_THE_NUMBER\n\n[附件] protected.png, list.txt');
  }
  const record = await exported(session, 'json');
  if (protection === 'off') assert.ok(record.includes(NAME), 'the record is whole');
  else {
    for (const withheld of ['身份证', 'pictures', 'WORDS_IN_THE_PICTURE']) assert.ok(!record.includes(withheld), 'the protected copy of the record has none of it either: ' + withheld);
    const rows = JSON.parse(record).messages; assert.equal(rows[2].attachments[0].name, 'protected.png'); assert.equal(rows[2].attachments[1].name, 'list.txt');
    assert.ok((await exported(session, 'json', { plaintext: true })).includes(NAME), 'the copy in plain text is the whole record');
  }
});

test('every file of a message is named, also when its name is part of a word in it', async () => {
  await mode('off');
  const session = await app.createSession({ title: 'Names', cwd: root }), at = new Date().toISOString(), files = (...names) => names.map((name, i) => ({ id: 'f' + i, name }));
  session.messages = [
    { role: 'user', content: 'please compare data.txt with last month', attachments: files('a.txt'), createdAt: at, turnSeq: 1 },
    { role: 'user', content: '季度报表.xlsx 也看一下', attachments: files('报表.xlsx', '1.png', '11.png'), createdAt: at, turnSeq: 2 },
    { role: 'user', content: '[Attachments] a.txt, b.txt', attachments: files('a.txt', 'b.txt'), createdAt: at, turnSeq: 3 },
    { role: 'user', content: '[附件] a.txt', attachments: files('a.txt', 'b.txt'), createdAt: at, turnSeq: 4 },
  ];
  await app.saveSession(session);
  const parts = (await exported(session, 'md', { locale: 'zh-CN' })).split('\n\n## ');
  assert.equal(parts[1], 'user\n\nplease compare data.txt with last month\n\n[附件] a.txt');
  assert.equal(parts[2], 'user\n\n季度报表.xlsx 也看一下\n\n[附件] 报表.xlsx, 1.png, 11.png');
  assert.equal(parts[3], 'user\n\n[Attachments] a.txt, b.txt', 'a message of files alone, written while the page was English');
  assert.equal(parts[4], 'user\n\n[附件] a.txt\n\n[附件] a.txt, b.txt', 'it does not name them all');
});

// The page says "no text output" of a turn that brought nothing at all (chat-static-renderer.js, `silent`). A plan, a step or a thought is not nothing.
for (const protection of ['off', 'enhanced']) test('a turn without words is not said to have brought nothing when the page shows something, protection ' + protection, async () => {
  await mode(protection);
  const texts = require('../../ruyi-workbench/app/public/locales/en-US.json'), session = await app.createSession({ title: 'Silent', cwd: root }), at = new Date().toISOString();
  const plan = (id, markdown, more = {}) => ({ id, type: 'plan', planId: 'p1', markdown, status: 'approved', ...more }), row = (more, turnSeq) => ({ role: 'assistant', content: '', createdAt: at, turnSeq, ...more });
  session.messages = [
    row({ segments: [plan('s1', '# OLD_PLAN'), plan('s2', '# THE_PLAN\n\n1. write to nobody@example.com')] }, 1),
    row({ content: 'PLAN: say it once', segments: [plan('s1', 'PLAN: say it once\n')] }, 2),
    row({ thinking: 'A_THOUGHT' }, 3),
    row({ toolCalls: [{ id: 't1', name: 'file_read', input: {}, result: 'x' }] }, 4),
    row({ nativeAgents: [{ toolUseId: 'n1' }] }, 5),
    row({ segments: [{ id: 's1', type: 'permission', status: 'denied' }] }, 6),
    row({ source: 'aborted', segments: [plan('s1', 'HALF_A_PLAN')] }, 7),
    row({ segments: [], toolCalls: [], nativeAgents: [] }, 8),
  ];
  await app.saveSession(session);
  const parts = (await exported(session, 'md', { locale: 'en-US' })).split('\n\n## ').map(part => part.trim());
  if (protection === 'off') assert.equal(parts[1], 'assistant\n\n' + texts['chat.planSegment'] + '\n\n# THE_PLAN\n\n1. write to nobody@example.com', 'the plan as it stands in the end');
  else { assert.ok(parts[1].includes('# THE_PLAN')); assert.ok(!parts[1].includes('nobody@example.com'), 'a plan passes the protection like the words: ' + parts[1]); }
  assert.equal(parts[2], 'assistant\n\nPLAN: say it once', 'a plan that is the words of the turn is there once');
  for (const at of [3, 4, 5, 6]) assert.equal(parts[at], 'assistant', 'nothing is claimed in row ' + at);
  assert.equal(parts[7], 'assistant\n\n' + texts['chat.planSegment'] + '\n\nHALF_A_PLAN\n\n' + texts['chat.stoppedByYou']);
  assert.equal(parts[8], 'assistant\n\n' + texts['chat.noTextOutput'], 'nothing at all: as the page says it');
});
