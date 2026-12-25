'use strict';
// "Worth remembering?" while protection is on. The model only sees codes in place of the protected words. The card is for the user
// and becomes a memory that every thread of the folder reads, so it has to hold the words again: a code belongs to one thread, and
// any other thread refuses a message with it. And what the check sends must be cut after the words are recognised, not before.
// The draft of a playbook goes the same way: it is stored for other threads too.
require('../lib/self-isolate-home');
// Protection keeps its codes with the key store of the program, and that one is Windows (credential_vault.unsupported elsewhere).
if (process.platform !== 'win32') { require('node:test').test('needs the key store of Windows', { skip: true }, () => {}); return; }
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startEngines } = require('../lib/turn-end-fixture');
const { textFrames } = require('../lib/fake-openai-provider');
const { vault } = require('../lib/privacy-test-fixture').fixture();

const WORD = '北极星计划', CODE = /\[\[RUYI_PVT:[A-Z]+:[a-f0-9]{32}\]\]/, KEY = 'sk-' + 'Q7wZ3xR9'.repeat(6);
let engines, app;
before(async () => {
  engines = await startEngines(['PrivacyCore', 'replayPendingMemoryProposal', 'saveConfirmedNewMemory', 'draftMemoryFromSession', 'draftPlaybookFromSession', 'playbookReuseSources', 'buildPlaybookIndexSection', 'saveUserPlaybook', 'normalizePlaybook', 'stewardImplPlaybooks', 'INTEGRATION_TOOL_HANDLERS', 'readMemoryProposalState', 'parseMemoryDraft', 'PrivacyGateway', 'buildMemoryPromptSection', 'mutateConfig', 'readConfig', 'runProviderCompact']); app = engines.app;
  Object.assign(global, { __looks: looks, __names: names });
  app.__eval(`{ const real = proposeMemoryFromSession; proposeMemoryFromSession = function (id, ...a) { const look = real.call(this, id, ...a); __looks.set(id, look); return look; }; }`);
  app.__eval(`{ const real = settleThreadBrief; settleThreadBrief = function (o) { const name = real.call(this, o); __names.set(o.sessionId, name); return name; }; }`);
  Object.assign(app.PrivacyCore.configHooks, { sealLocal: vault.sealLocal, openLocal: vault.openLocal });
  engines.state.config = { privacyModeV1: 'basic', credentialEncryptionV1: true, privacyRulesV1: [{ id: 'word', kind: 'literal', value: WORD, category: 'INTERNAL' }], providers: engines.config.providers.map(row => ({ ...row, apiKey: '' })) };
});
after(() => { engines.state.config = {}; engines.use('provider'); return engines.close(); });
// The model writes back what it was given, codes and all.
const checks = [];
function repeats(req) {
  const code = (JSON.stringify(req.messages.at(-1).content).match(CODE) || ['(none)'])[0];
  if (/严格审稿人/.test(req.raw)) { checks.push(req.raw); return textFrames(JSON.stringify({ decision: 'propose', confidence: 0.95, durability: 'durable', name: code + ' 的文档用两级标题', description: '写 ' + code + ' 的文档时', type: 'convention', scope: 'project', body: code + ' 的文档一律用两级标题,最后附变更记录。', reason: '用户这样要求' })); }
  if (/抽象成一条可复用记忆的助手/.test(req.raw)) { checks.push(req.raw); return textFrames(JSON.stringify({ name: code + ' 的文档用两级标题', description: '写文档时', type: 'convention', body: code + ' 的文档一律用两级标题。' })); }
  if (/抽象成可复用 playbook 模板的助手/.test(req.raw)) { checks.push(req.raw); return textFrames(JSON.stringify({ id: 'weekly', title: code + ' 的周报', desc: '按部门汇总', inputs: [{ key: 'folder', label: '周报文件夹', type: 'folder' }], promptTemplate: '读 {folder} 里的文件,写 ' + code + ' 的周报。' })); }
  return textFrames('no');
}
const answer = '好的,以后的文档一律用两级标题,最后附变更记录。这是一条固定的约定,我每次都会照做,写完再检查一遍格式和编号。'.repeat(2);
const looks = new Map(), names = new Map();   // thread -> what the check after its last turn came to, and its name
const card = async turn => { await looks.get(turn.id); return app.replayPendingMemoryProposal(turn.id); };
// The small requests of the workbench, all of them: the check of a memory, the name of the thread, a draft.
const small = [], judged = answers => req => { small.push(req); return answers(req); };
// A case says something only if the value left in no request at all, and if the model was asked about the memory with a code in its place.
// These are two different faults, the first one a leak, so each has its own words. The name of a thread is asked for at the same time as
// the check and may come before it, after it or not at all: only the check itself counts as asked.
async function wentOutAsCode(turn, value, what) {
  await names.get(turn.id); const look = await looks.get(turn.id);
  const kind = req => req.tools.length ? 'the turn itself' : /严格审稿人/.test(req.raw) ? 'the check of the memory' : 'another small request';
  assert.deepEqual([...engines.state.requests, ...small].filter(req => req.raw.includes(value)).map(kind), [], what + ': THE VALUE ITSELF WENT OUT, in');
  const end = turn.events.findLast(event => ['result', 'error'].includes(event.type));
  assert.equal(end?.ok, true, what + ': nothing went out, but the turn did not end well: ' + JSON.stringify(end));
  const asked = small.filter(req => kind(req) === 'the check of the memory');
  assert.equal(asked.length, 1, what + ': nothing went out, but the model was not asked once about the memory: ' + (look ? look.reason || 'a card' : 'the check did not begin'));
  assert.match(JSON.stringify(asked[0].messages.at(-1).content), CODE, what + ': the model was asked, but without a code');
}

test('the card has the words of the user, and a saved memory leaves every other thread of the folder usable', async () => {
  engines.state.judge = repeats; checks.length = 0;
  const turn = await engines.run('provider', { message: WORD + ' 的文档以后一律用两级标题,最后附变更记录。', answer, script: { file: false } }), waits = await card(turn);
  assert.equal(checks.length, 1); assert.equal(checks[0].includes(WORD), false, 'the word stays here'); assert.match(checks[0], CODE);
  assert.equal(waits.proposal?.name, WORD + ' 的文档用两级标题'); assert.doesNotMatch(JSON.stringify(waits), CODE);
  assert.equal((await app.saveConfirmedNewMemory(turn.id, waits.proposalId, { ...waits.proposal }, engines.work)).ok, true);
  const other = await engines.run('provider', { message: '你好', answer: '你好。', script: { file: false } });
  assert.deepEqual([other.events.findLast(e => e.type === 'result').ok, engines.state.requests.length > 0], [true, true], JSON.stringify(other.events.findLast(e => e.type === 'result')));
  assert.equal(engines.state.requests.some(req => req.raw.includes(WORD)), false, 'and the memory goes out with a code in place of the word');
});

test('the draft of the button "save as memory" has the words as well', async () => {
  engines.state.judge = repeats; checks.length = 0;
  const turn = await engines.run('provider', { message: WORD + ' 的文档用两级标题', answer: '好的。', script: { file: false } });
  await card(turn); checks.length = 0;
  const { ok, draft, error } = await app.draftMemoryFromSession(turn.id);
  assert.deepEqual([ok, draft?.name], [true, WORD + ' 的文档用两级标题'], error); assert.equal(checks.at(-1).includes(WORD), false);
});

test('the draft of a playbook has the words as well, and never a value that another thread would not recognise', async () => {
  const rules = engines.state.config; engines.state.judge = repeats;
  const draftOf = async message => {
    const turn = await engines.run('provider', { message, answer: '好的。', script: { file: false } });
    await card(turn); checks.length = 0;
    return app.draftPlaybookFromSession(turn.id);
  };
  const { ok, draft, error } = await draftOf(WORD + ' 的周报按部门汇总');
  assert.deepEqual([ok, draft?.title, draft?.promptTemplate], [true, WORD + ' 的周报', '读 {folder} 里的文件,写 ' + WORD + ' 的周报。'], error);
  assert.equal(checks.at(-1).includes(WORD), false, 'the word stays here');
  engines.state.config = { ...rules, privacyModeV1: 'enhanced', privacyRulesV1: [] };
  try {
    const refused = await draftOf('数据库密码:Tianhe#2026x\n把周报按部门汇总。');
    assert.match(checks.at(-1) || '', CODE, 'the thread itself protects it'); assert.equal(checks.at(-1).includes('Tianhe#2026x'), false);
    assert.deepEqual([refused.ok, refused.draft], [false, undefined], 'without "password:" in front of it nobody protects it'); assert.match(refused.error, /受保护/);
    // Not only in the texts: whatever the model puts the code into.
    const good = { id: 'weekly', title: '周报', desc: '按部门汇总', icon: 'W', inputs: [{ key: 'folder', label: '周报文件夹', type: 'folder' }], promptTemplate: '读 {folder} 里的文件,写周报。' };
    let field = null;
    engines.state.judge = req => { if (!/抽象成可复用 playbook 模板的助手/.test(req.raw)) return textFrames('no'); checks.push(req.raw); const code = (JSON.stringify(req.messages.at(-1).content).match(CODE) || ['(none)'])[0]; return textFrames(JSON.stringify(field(code))); };
    for (const [where, make] of [['icon', code => ({ ...good, icon: code })], ['key', code => ({ ...good, inputs: [{ key: code, label: '密钥', type: 'text' }] })], ['label', code => ({ ...good, inputs: [{ key: 'pw', label: '像 ' + code + ' 这样', type: 'text' }] })],
      ['a title that is cut inside it', code => ({ ...good, title: '周'.repeat(115) + code })]]) {
      field = make; const answer = await draftOf('数据库密码:Tianhe2026x\n把周报按部门汇总。');
      assert.match(checks.at(-1) || '', CODE, where + ': the thread itself protects it'); assert.deepEqual([answer.ok, JSON.stringify(answer).includes('Tianhe')], [false, false], where);
    }
    assert.match(checks.at(-1), /上一次的输出里还留着受保护内容的代号/, 'the second try is told what was wrong');
    field = code => ({ ...good, id: 'weekly-' + code, note: code, reuse: { schema: 1, source: { sessionId: 's', resultRef: 'a'.repeat(64), turnSeq: 1 }, corrections: [], checks: ['连接串里的 ' + code + ' 可用'] } });
    const named = await draftOf('数据库密码:Tianhe2026x\n把周报按部门汇总。'); assert.equal(named.ok, true, named.error); assert.equal(/Tianhe|RUYI/.test(JSON.stringify(named)), false, 'an id is no text: it gets another one, and what is not stored does not count');
    // With a selection the inputs are given. A model that does as it is told must get a draft.
    field = () => good;
    const turn = await engines.run('provider', { message: '数据库密码:Tianhe2026x\n把周报按部门汇总。', answer: '周报写好了,按部门分了三节。', script: { file: false } }); await card(turn); checks.length = 0;
    const sources = await app.playbookReuseSources(turn.id);
    const chosen = await app.draftPlaybookFromSession(turn.id, { selection: { resultRef: sources.results.at(-1).ref, correctionRefs: [], inputs: good.inputs, checks: ['分了部门'] } });
    assert.equal(chosen.ok, true, chosen.error); assert.match(checks[0], /用概括的说法代替/); assert.doesNotMatch(checks[0], /改成一个让用户填写的输入项/);
  } finally { engines.state.config = rules; }
});

test('a word that stands twice in a title, or a code that the model made up: the card is whole, or there is none', async () => {
  const long = code => ({ decision: 'propose', confidence: 0.95, durability: 'durable', name: `签${code}的合同时,一律按约定用三级编号;${code}`, description: '签 ' + code + ' 的合同时', type: 'convention', scope: 'project', body: code + ' 的合同一律用三级编号,末页附签字清单。', reason: code.repeat(5) });
  const contract = '好的,以后的合同一律用三级编号,末页附签字清单。这是一条固定的约定,我每次都会照做,签之前再核对一遍编号和清单。'.repeat(2);
  let answers = [];
  engines.state.judge = req => { const code = (JSON.stringify(req.messages.at(-1).content).match(CODE) || ['(none)'])[0], next = answers.length > 1 ? answers.shift() : answers[0]; return textFrames(JSON.stringify(next(code))); };
  answers = [long];
  const turn = await engines.run('provider', { message: WORD + ' 的合同以后一律用三级编号,末页附签字清单。', answer: contract, script: { file: false } });
  assert.equal((await card(turn)).proposal?.name, `签${WORD}的合同时,一律按约定用三级编号;${WORD}`);
  assert.equal((await app.draftMemoryFromSession(turn.id)).draft?.name, `签${WORD}的合同时,一律按约定用三级编号;${WORD}`);
  // Made up: no card, and the draft is asked for once more, as after an answer that is no JSON.
  const made = () => long('[[RUYI_PVT:INTERNAL:' + 'ab'.repeat(16) + ']]');
  answers = [made]; assert.equal((await card(await engines.run('provider', { message: WORD + ' 的合同以后一律用三级编号,末页附签字清单。', answer: contract, script: { file: false } }))).proposal, null);
  answers = [made, long]; assert.equal((await app.draftMemoryFromSession(turn.id)).ok, true);
  answers = [made]; assert.match((await app.draftMemoryFromSession(turn.id)).error, /合法的记忆 JSON/);
});

test('a value that is protected only for the words around it makes no card: in a memory those words are gone', async () => {
  const said = '好的,以后写邮件一律用正式称呼,末尾附联系方式。这是一条固定的约定,我每次都会照做,发之前再核对一遍称呼和落款。'.repeat(2), plain = engines.state.config;
  engines.state.config = { ...plain, privacyModeV1: 'enhanced', privacyRulesV1: [] };
  // The model puts the code that it is told to into one field of its answer.
  let pick = 0, field = 'body';
  const echo = engines.state.judge = judged(req => {
    const found = [...new Set(JSON.stringify(req.messages.at(-1).content).match(new RegExp(CODE, 'g')) || [])];
    const row = { name: '写邮件用正式称呼', description: '写邮件时', body: '写邮件一律用正式称呼,末尾附联系方式。' }; row[field] += ' ' + (found[pick] || '(none)');
    return textFrames(JSON.stringify({ decision: 'propose', confidence: 0.95, durability: 'durable', type: 'preference', scope: 'project', reason: '用户这样要求', ...row }));
  });
  try {
    for (const [what, line, value] of [['a name', '客户姓名:张伟', '张伟'], ['a password', '数据库密码:Tianhe#2026x', 'Tianhe#2026x'], ['an address', '家庭住址:北京市朝阳区建国路88号3单元502', '建国路88号']]) for (field of ['name', 'description', 'body']) {
      small.length = 0;
      const turn = await engines.run('provider', { message: line + '\n以后写邮件一律用正式称呼,末尾附联系方式。', answer: said, script: { file: false } }), waits = await card(turn);
      await wentOutAsCode(turn, value, what + ' in ' + field);
      assert.deepEqual([waits.proposal, JSON.stringify(await app.readMemoryProposalState(turn.id)).includes(value)], [null, false], what + ' in ' + field);
      const draft = await app.draftMemoryFromSession(turn.id); assert.equal(draft.ok, false, what + ': the draft as well');
    }
    // Written against other characters a short value is not found again by the thread that knows it. That is no proof that others protect it.
    field = 'glued';
    for (const [line, value, words] of [['门禁密码:482913', '482913', code => '进门时输入' + code + '再推门。'], ['WiFi密码:Ab12cd', 'Ab12cd', code => '网络名是 wifi_' + code + 'x。'], ['工号:A7731', 'A7731', code => '编号写成 id' + code + '。']]) {
      engines.state.judge = judged(req => { const code = (JSON.stringify(req.messages.at(-1).content).match(CODE) || ['(none)'])[0]; return textFrames(JSON.stringify({ decision: 'propose', confidence: 0.95, durability: 'durable', type: 'preference', scope: 'project', reason: '用户这样要求', name: '写邮件用正式称呼', description: '写邮件时', body: '写邮件一律用正式称呼,末尾附联系方式。' + words(code) })); }); small.length = 0;
      const turn = await engines.run('provider', { message: line + '\n以后写邮件一律用正式称呼,末尾附联系方式。', answer: said, script: { file: false } });
      const waits = await card(turn); await wentOutAsCode(turn, value, line);
      assert.equal(waits.proposal, null, line); assert.equal((await app.draftMemoryFromSession(turn.id)).ok, false, line);
    }
    // A field that is JSON itself, where a restored value could get another spelling; and a draft without a description, for which the list
    // of another thread takes the first words of the body and leaves the heading out.
    for (const [line, value, body, description] of [['数据库密码:Tian\\he#2026x', 'he#2026x', code => JSON.stringify({ use: '连接串填 ' + code + ' 即可,写邮件一律用正式称呼' }), '写邮件时'], ['客户姓名:张伟', '张伟', code => '# 客户姓名:\n' + code + '\n写邮件一律用正式称呼,末尾附联系方式。', '']]) {
      const row = code => ({ decision: 'propose', confidence: 0.95, durability: 'durable', type: 'preference', scope: 'project', reason: '用户这样要求', name: '写邮件用正式称呼', description, body: body(code) });
      engines.state.judge = judged(req => textFrames(JSON.stringify(row((JSON.stringify(req.messages.at(-1).content).match(CODE) || ['(none)'])[0])))); small.length = 0;
      const turn = await engines.run('provider', { message: line + '\n以后写邮件一律用正式称呼,末尾附联系方式。', answer: said, script: { file: false } });
      const waits = await card(turn); await wentOutAsCode(turn, value, line);
      assert.equal(waits.proposal, null, line); assert.equal((await app.draftMemoryFromSession(turn.id)).ok, false, line);
    }
    engines.state.judge = echo;
    // What is known by itself stays protected in every thread, so it may stand in a card.
    field = 'body';
    const turn = await engines.run('provider', { message: '以后写邮件一律用正式称呼,末尾附联系方式 13800138000。', answer: said, script: { file: false } }), waits = await card(turn);
    assert.match(waits.proposal?.body || '', /13800138000/);
    assert.equal((await app.saveConfirmedNewMemory(turn.id, waits.proposalId, { ...waits.proposal }, engines.work)).ok, true);
    await engines.run('provider', { message: '你好', answer: '你好。', script: { file: false } });
    assert.equal(engines.state.requests.some(req => req.raw.includes('13800138000')), false, 'another thread sends a code in its place');
  } finally { engines.state.config = plain; }
});

// Reading a long thread takes a while, and the settings can change in the middle of it. The turn then used to run to its end with the old
// rules, under the signature of the new ones, so that no later check noticed.
test('a protection that is switched on or made stronger while a thread is still being read counts for what is about to start', async () => {
  const plain = engines.state.config, seen = []; let armed = false;
  global.__whileReading = async () => { if (!armed) return; armed = false; seen.push((await app.readConfig()).privacyModeV1); await app.mutateConfig(config => { config.privacyModeV1 = 'enhanced'; }); };
  app.__eval(`{ const real = loadSession; loadSession = async function (...a) { const session = await real.apply(this, a); await __whileReading(); return session; }; }`);
  engines.state.judge = judged(() => textFrames('no'));
  try {
    for (const from of ['basic', 'off']) {
      engines.state.config = { ...plain, privacyModeV1: from }; small.length = 0;
      const session = await engines.thread('provider'); armed = true;
      const turn = await engines.run('provider', { session, message: '客户姓名:张伟\n以后写邮件一律用正式称呼,末尾附联系方式。', answer: '好的,以后写邮件一律用正式称呼,末尾附联系方式。这是一条固定的约定,我每次都会照做,发之前再核对一遍称呼和落款。'.repeat(2), script: { file: false } });
      await wentOutAsCode(turn, '张伟', 'from ' + from); assert.equal(seen.pop(), from, 'the turn had read the settings from before');
      assert.equal(await app.PrivacyGateway.displayText(turn.id, engines.state.requests[0].raw.match(CODE)[0]), '张伟', 'from ' + from + ': the code belongs to this thread, not to the requests that belong to none');
    }
    // By hand: the texts of the thread are cut into pieces, and nobody recognises half a value.
    engines.state.config = { ...plain, privacyModeV1: 'off' };
    const turn = await engines.run('provider', { message: '客户姓名:张伟\n写一封邮件。', answer: '好的。', script: { file: false } });
    await looks.get(turn.id); await names.get(turn.id); small.length = 0; armed = true;
    await assert.rejects(app.runProviderCompact(turn.id, { mode: 'summary' }), /policy_changed/); assert.deepEqual([seen.pop(), small.length], ['off', 0]);
  } finally { armed = false; engines.state.config = plain; }
});

test('the line of a memory in the list of another thread does not cut a value in two', () => {
  const line = description => app.buildMemoryPromptSection([{ id: 'mem_1', name: 'Mails', description, type: 'preference', scope: 'project', body: 'x', file: 'mem_1.md' }], 'openai', engines.config, [], {});
  app.PrivacyGateway.configure({ privacyModeV1: 'enhanced', credentialEncryptionV1: true, privacyRulesV1: [], providers: [] });
  try {
    const text = line('写邮件时'.repeat(38) + ' 13800138000 号'); assert.match(text, /写邮件时/); assert.doesNotMatch(text, /1380/);
  } finally { app.PrivacyGateway.configure({ privacyModeV1: 'off', providers: [] }); }
  assert.match(line('写邮件时'.repeat(38) + ' 13800138000 号'), /1380013(?!8000)/, 'without protection the line is as long as before');
});

test('and neither does a list of playbooks', async () => {
  const number = '13800138000', playbook = app.normalizePlaybook({ id: 'cut-list', title: '周'.repeat(57) + ' ' + number, desc: '写'.repeat(116) + ' ' + number + ' ' + '写'.repeat(28) + ' ' + number, inputs: [{ key: 'k', label: '周'.repeat(57) + ' ' + number, type: 'text' }], promptTemplate: '写 {k}' });
  await app.saveUserPlaybook(playbook);
  app.PrivacyGateway.configure({ privacyModeV1: 'enhanced', credentialEncryptionV1: true, privacyRulesV1: [], providers: [] });
  try {
    const config = engines.config, mine = rows => rows.find(row => row.id === 'cut-list');
    const steward = mine((await app.stewardImplPlaybooks({ q: 'cut-list' }, {}, config)).playbooks), model = mine((await app.INTEGRATION_TOOL_HANDLERS.playbook_list.handler({}, { config, session: { id: 'x', cwd: engines.work } })).playbooks);
    const index = app.buildPlaybookIndexSection([{ ...playbook, id: 'x' }], config).split('\n').find(line => line.includes('写写'));
    for (const [where, text] of Object.entries({ 'steward title': steward.title, 'steward text': steward.description, 'steward input': steward.inputs[0].label, 'tool title': model.title, 'tool text': model.description, index }))
      assert.deepEqual([/[写周]{9}/.test(text), /\d/.test(text.replaceAll(number, ''))], [true, false], where + ': ' + text);
  } finally { app.PrivacyGateway.configure({ privacyModeV1: 'off', providers: [] }); }
});

test('a value at the length limit of a field is not cut in two', async () => {
  app.PrivacyGateway.configure({ privacyModeV1: 'enhanced', credentialEncryptionV1: true, privacyRulesV1: [], providers: [] });
  const long = '写邮件一律用正式称呼'.repeat(11) + '号码 ';   // 113 of 120 characters
  const at = app.parseMemoryDraft({ name: long + '13800138000', body: 'x' });
  assert.equal(/1380/.test(at.name), false, at.name);
});

test('a private value across the cut leaves as a whole code or not at all', async () => {
  engines.state.judge = repeats;
  const start = '以后每次都按这个来。', at = (limit, before) => before + '甲'.repeat(limit - 10 - before.length) + ' ' + KEY + ' 完';
  for (const [who, message, says] of [['the words of the user', at(2200, start), answer], ['the answer', start + '文档一律用两级标题,最后附变更记录。', at(2600, answer)]]) {
    checks.length = 0;
    await card(await engines.run('provider', { message, answer: says, script: { file: false } }));
    assert.equal(checks.length, 1, who); assert.equal(checks[0].includes(KEY.slice(0, 7)), false, who); assert.match(checks[0], CODE, who);
  }
  checks.length = 0;
  const turn = await engines.run('provider', { message: at(800, start), answer: '好的。', script: { file: false } });
  await card(turn); checks.length = 0; await app.draftMemoryFromSession(turn.id);
  assert.ok(checks.length); assert.equal(checks.some(raw => raw.includes(KEY.slice(0, 7))), false, 'the draft');
  const task = await engines.run('provider', { message: at(4000, start), answer: '好的。', script: { file: false } });
  await card(task); checks.length = 0; await app.draftPlaybookFromSession(task.id);
  assert.ok(checks.length); assert.equal(checks.some(raw => raw.includes(KEY.slice(0, 7))), false, 'the draft of a playbook');
});
