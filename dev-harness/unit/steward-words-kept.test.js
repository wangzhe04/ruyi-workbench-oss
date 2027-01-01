'use strict';
// Plan 170, item 1: what the person told the steward stays, word for word and with its time, however often the talk is summarised.
//
// Why the old code is red: 10 CompactionPlan.continuity kept the first sentence and at most three of the last eight; "do not touch this thread before
// Friday" was gone after six summaries ([1] [2]). One pasted file too many threw all of them away ([4]). The beginning pointed at a section 【目标】 that
// the summary of the steward does not have, and none of its sections was about wishes ([1] [5]).
// Red on 7dbe629f1: the wishes of the last hours were lost after the clearing by 24 hours ([3] [7]); a sentence that was stopped looked like any other
// ([8]); a row of the inbox was called the first request of the person ([9]); short answers filled the room with times ([10]).
const { test, before, after } = require('node:test'), assert = require('node:assert/strict');
const world = require('../lib/steward-restart-world');
let app;
before(async () => { await world.open(); app = await world.start(); });
after(() => world.close());

const WISHES = ['以后晚上十一点以后别叫我', '合同金额一律用含税价，别用未税价', '给王经理的邮件你永远不要自己发', '报表里的日期都写成年月日', '宏远那家供应商先别联系', '新增的线程一律不许装软件', '周三下午我不在，等周四再问我', '超过五万元的差异要单独列出来'];
const START = new Date(2026, 5, 4, 8, 0).getTime(), at = minute => new Date(START + minute * 60000).toISOString();
const says = (content, minute, more = {}) => ({ role: 'user', content, createdAt: at(minute), ...more });
const plan = (history, more = {}) => app.CompactionPlan.create({ history, trigger: 'auto', budgetOverride: 60000, config: app.defaultConfig(), ...more });
async function compact(session, history, more) {
  const made = plan(history, more), kept = await app.CompactionPlan.continuity(made, session, history);
  return { kept, history: app.CompactionPlan.reseed(made, '①已经做出的决定\n- 开了三条线程。', { continuity: kept.block, steward: kept.steward }) };
}
// Work between two things the person says: enough that the end of the talk that is kept word for word does not reach back to them.
const work = n => Array.from({ length: 12 }, (_, i) => [{ role: 'user', content: `[收件箱] 第 ${n}.${i} 批：${'进展说明'.repeat(400)}` }, { role: 'assistant', content: '看过了。'.repeat(300) }]).flat();
const quoted = block => block.split('\n').filter(line => /^- \d{4}-/.test(line)).map(line => [line.slice(2, 18), JSON.parse(line.slice(19))]);

test('[1] eight wishes and twelve summaries that keep nothing: all eight are there, with their time, the newest first', async () => {
  const first = '帮我起三条任务并一直盯着', session = { kind: 'steward', messages: [says(first, 0)] };
  let history = [{ role: 'user', content: first + '\n\n[本条消息发送于 …]' }, { role: 'assistant', content: '好。' }], kept;
  for (let round = 0; round < 12; round++) {
    if (WISHES[round]) { session.messages.push(says(WISHES[round], 60 * (round + 1))); history.push({ role: 'user', content: WISHES[round] }, { role: 'assistant', content: '记住了。' }); }
    session.messages.push(says('[收件箱] 又一批', 60 * (round + 1) + 5, { meta: { origin: 'inbox' } }));
    ({ kept, history } = await compact(session, [...history, ...work(round)]));
  }
  assert.deepEqual(quoted(kept.block), [first, ...WISHES].map((wish, i) => [`2026-06-04 ${String(8 + i).padStart(2, '0')}:00`, wish]).reverse());
  const [{ content }] = history;
  for (const wish of [first, ...WISHES]) assert.equal(content.split(wish).length, 2, 'once and not twice: ' + wish);
  assert.match(content, /后说的算数/); assert.doesNotMatch(content, /目标|收件箱|最初请求/); assert.equal(kept.meta.retainedInstructions, 9);
});

test('[2] about six thousand characters, the newest first; what does not fit is counted, and nothing is picked out of the older ones', async () => {
  const session = { kind: 'steward', messages: [says('开始', 0)] }, long = '合同'.repeat(2000) + '最后一句：别寄出';
  session.messages.push(says('最早的一条：不要动归档', 1)); for (let i = 0; i < 30; i++) session.messages.push(says(`第${i}条，` + '要求'.repeat(150), 10 + i));
  session.messages.push(says(long, 90), says('再问一次', 91), says('再问一次', 92));
  const { kept } = await compact(session, [{ role: 'user', content: '开始' }, ...work(1)]), rows = quoted(kept.block);
  assert.deepEqual([rows[0], rows.filter(([, text]) => text === '再问一次').length], [['2026-06-04 09:32', '再问一次'], 1]);
  assert.match(rows[1][1], /^合同.*中间省略.*最后一句：别寄出$/); assert.ok(rows[1][1].length <= 1500);
  const total = rows.reduce((sum, [, text]) => sum + text.length, 0); assert.ok(total > 5000 && total <= 6000, String(total));
  assert.deepEqual(rows.slice(2, -1).map(([, text]) => Number(/^第(\d+)条/.exec(text)[1])), Array.from({ length: rows.length - 3 }, (_, i) => 29 - i), 'without a gap');
  assert.doesNotMatch(kept.block, /不要动归档/); assert.match(kept.block, new RegExp(`更早的还有 ${1 + 1 + 30 + 2 - rows.length} 句`));
  const small = await compact(session, [{ role: 'user', content: '开始' }, ...work(1)], { budgetOverride: 20000 });
  assert.ok(small.kept.block.length < 2400, 'a small model gets fewer');
});

test('[3] taken back, put away, or not said by the person: it does not come; what the clearing by 24 hours leaves does', async () => {
  const session = await app.loadSession('steward') || Object.assign(await app.createSession({ title: 's' }), { id: 'steward', kind: 'steward' }), hour = 60;
  const now = Date.now(), say = (content, hoursAgo, more = {}) => ({ role: 'user', content, turnSeq: 1, createdAt: new Date(now - hoursAgo * hour * 60000).toISOString(), ...more });
  session.kind = 'steward'; session.messages = [say('前天说的', 40), say('上午说的', 5)]; session.providerHistory = [{ role: 'user', content: '前天说的' }]; await app.saveSession(session);
  const archived = await app.stewardArchiveConversation({ stewardConversationRetention: '24h' }, new Date(now).toISOString());
  assert.deepEqual([archived.archived, archived.kept], [1, 1]);
  const live = await app.loadSession('steward');
  assert.deepEqual([live.messages.map(m => m.content), live.providerHistory], [['上午说的'], []], 'the next turn gives the model again what is left on the page ([7])');
  live.messages.push(...['新的要求', '说错了的话'].map(text => ({ role: 'user', content: text, turnSeq: 2, createdAt: new Date(Date.now() + 1000).toISOString() })),
    ...['inbox', 'steward', 'agent_wake'].map(origin => say('不是人说的', -1, { meta: { origin } })), say('自动续跑', -1, { source: 'mission-driver' }));
  await app.saveSession(live);
  const words = async session => quoted((await compact(session, [{ role: 'user', content: '…' }, ...work(1)])).kept.block).map(([, text]) => text);
  assert.deepEqual(await words(await app.loadSession('steward')), ['说错了的话', '新的要求', '上午说的']);
  const back = await app.loadSession('steward'); back.messages = back.messages.filter(m => m.content !== '说错了的话');       // what 02 rewindSession leaves
  assert.deepEqual(await words(back), ['新的要求', '上午说的']);
  await app.saveSession(live); await app.stewardArchiveConversation({}, new Date().toISOString(), { reset: true });
  assert.deepEqual((await app.loadSession('steward')).messages, [], 'a new conversation begins with nothing');
});

test('[4] private values go as before; a sentence that cannot be taken along costs itself and not the others', async () => {
  const vault = require('../lib/privacy-test-fixture').fixture().vault, { PrivacyGateway, PrivacyCore } = app;
  Object.assign(PrivacyCore.configHooks, { sealLocal: vault.sealLocal, openLocal: vault.openLocal });
  const config = { privacyModeV1: 'enhanced', privacyRulesV1: [], privacyTechnicalV1: false, providers: [], defaultWorkspace: world.HOME };
  // The program runs and reads its settings now and then; they say 'off', and the gateway would follow them in the middle of this test.
  const follow = PrivacyCore.configHooks.configurePrivacy; PrivacyCore.configHooks.configurePrivacy = () => {};
  PrivacyGateway.configure(config);
  try {
    await PrivacyGateway.run('steward-words', config, async () => {
      const messages = [says('开始', 0), says('禁止联系 person@example.com', 1), says('x'.repeat(9 * 1024 * 1024), 2), says('不要发布，api_key=example-demo-password', 3)];
      const { block } = (await compact({ kind: 'steward', messages }, [{ role: 'user', content: '开始' }, ...work(1)])).kept;
      assert.match(block, /禁止联系 «redacted»/); assert.match(block, /不要发布/); assert.match(block, /- 2026-06-04 08:02 \(这句话没能带上/);
      assert.doesNotMatch(block, /example\.com|RUYI_PVT|demo-password|xxxx/);
    });
  } finally { PrivacyCore.configHooks.configurePrivacy = follow; PrivacyGateway.configure({ privacyModeV1: 'off' }); vault.clear(); }
});

test('[5] an ordinary thread is summarised as before', async () => {
  const messages = [says('先完成需求', 0), ...WISHES.map((wish, i) => says(wish, i + 1))], rows = messages.map(({ role, content }) => ({ role, content }));
  const { kept, history } = await compact({ messages }, [...rows, ...work(1)]);
  assert.deepEqual([kept.steward, kept.meta.retainedInstructions], [undefined, 3]);
  assert.match(history[0].content, /^最初请求\(仅作历史来源,是否仍有效以摘要目标为准\):\n先完成需求\n\n【压缩摘要】/); assert.match(history[0].content, /接续依据:摘要中的【目标】/); assert.match(history[0].content, /【近期用户输入摘录，按时间先后】/);
});

test('[6] a real talk: the summary is asked for the wishes, and the next request to the model holds them, also when the service refused the length', async () => {
  const asked = [], filler = '合同金额核对说明与附件条款'.repeat(60);
  world.answer = req => {
    const text = JSON.stringify(req.body.messages); asked.push({ text, summary: !req.body.tools?.length });
    return refuse && !asked.at(-1).summary && !asked.slice(0, -1).some(row => row.summary) ? { status: 400, json: { error: { message: "This model's maximum context length is 32000 tokens", code: 'context_length_exceeded' } } } : null;
  };
  let refuse = false;
  for (const [window, name] of [[32000, 'by itself'], [1000000, 'after a refusal']]) {
    refuse = window > 32000; asked.length = 0; world.config.providers[0].contextWindow = window; require('node:fs').writeFileSync(require('node:path').join(world.HOME, 'config.json'), JSON.stringify(world.config));
    await app.stewardArchiveConversation({}, new Date().toISOString(), { reset: true });
    const session = await app.loadSession('steward'); session.messages = []; session.providerHistory = [];
    for (let i = 0; i < 40; i++) for (const [role, content] of [['user', WISHES[i] || filler + i], ['assistant', '好。' + filler]]) {
      session.messages.push({ role, content, turnSeq: i + 1, createdAt: at(i), ...(role === 'user' && !WISHES[i] ? { meta: { origin: 'inbox' } } : {}) }); session.providerHistory.push({ role, content });
    }
    session.turnSeq = 40; session.providerHistoryCursor = session.messages.length; await app.saveSession(session);
    assert.equal((await app.runStewardTurn({ trigger: 'user', message: '现在到哪一步了' })).ok, true, name);
    assert.ok(asked.some(row => row.summary && /用户的要求和禁止/.test(row.text)), name + ': the note has a section for them');
    const last = asked.findLast(row => !row.summary).text;
    assert.deepEqual(WISHES.slice(1).filter(wish => !last.includes(wish)), [], name); assert.match(last, /压缩摘要/, name);
  }
});

// A real talk goes on: what the model is asked, then forty rounds of work and a small window, so that the next turn begins with a summary.
async function goesOn(session) {
  const asked = [], filler = '合同金额核对说明与附件条款'.repeat(60), window = size => { world.config.providers[0].contextWindow = size; require('node:fs').writeFileSync(require('node:path').join(world.HOME, 'config.json'), JSON.stringify(world.config)); };
  world.answer = req => { asked.push({ text: JSON.stringify(req.body.messages), summary: !req.body.tools?.length }); return null; };
  window(1000000); session.kind = 'steward'; await app.saveSession(session);
  assert.equal((await app.runStewardTurn({ trigger: 'user', message: '现在到哪一步了' })).ok, true);
  const before = asked.findLast(row => !row.summary).text, live = await app.loadSession('steward');
  const from = Number(live.turnSeq) || 0;   // the count only goes up (02 sessionRoundHighWater): a copy with a lower one would be taken for an old copy
  for (let i = 0; i < 40; i++) for (const [role, content] of [['user', filler + i], ['assistant', '好。' + filler]]) {
    live.messages.push({ role, content, turnSeq: from + 1 + i, createdAt: new Date().toISOString(), ...(role === 'user' ? { meta: { origin: 'inbox' } } : {}) }); live.providerHistory.push({ role, content });
  }
  live.turnSeq = from + 40; live.providerHistoryCursor = live.messages.length; await app.saveSession(live); window(32000);
  assert.equal((await app.runStewardTurn({ trigger: 'user', message: '继续' })).ok, true); assert.ok(asked.some(row => row.summary), 'there was a summary');
  return { before, after: asked.findLast(row => !row.summary).text };
}
const talk = async (...rows) => { await app.stewardArchiveConversation({}, new Date().toISOString(), { reset: true }); const live = await app.loadSession('steward'); return Object.assign(live, { messages: rows.map(([role, content, hoursAgo, turnSeq, more]) => ({ role, content, turnSeq, createdAt: new Date(Date.now() - hoursAgo * 3600000).toISOString(), ...more })), turnSeq: Math.max(9, Number(live.turnSeq) || 0) }); };

test('[7] the talk is kept for 24 hours: after the clearing the model knows the wishes of this morning, before and after a summary', async () => {
  const mine = WISHES.slice(0, 3), session = await talk(['user', '前天说的', 48, 1], ['assistant', '好。', 48, 1], ...mine.flatMap((wish, i) => [['user', wish, 3, 2 + i], ['assistant', '记住了。', 3, 2 + i]]));
  await app.saveSession(session); assert.deepEqual(await app.stewardArchiveConversation({ stewardConversationRetention: '24h' }, new Date().toISOString()).then(({ archived, kept }) => [archived, kept]), [2, 6]);
  const { before, after } = await goesOn(await app.loadSession('steward'));
  for (const [name, text] of Object.entries({ before, after })) assert.deepEqual([mine.filter(wish => !text.includes(wish)), text.includes('前天说的')], [[], false], name);
});

test('[8] a sentence whose answer was stopped is still marked so after the summary', async () => {
  const { before, after } = await goesOn(await talk(['user', '帮我盯着三条线程', 3, 1], ['assistant', '好。', 3, 1], ['user', '把旧版本全部删掉', 2, 2], ['assistant', '', 2, 2, { source: 'aborted' }]));
  assert.match(before, /把旧版本全部删掉[^{}]*"\},\{"role":"assistant","content":"\[stopped before answering\]"/);
  assert.match(after, /\\"把旧版本全部删掉\\"\(这句还没答完就停下了。要求和禁止照旧算数;要办的事,还要不要做先问用户\)/); assert.match(after, /\\"帮我盯着三条线程\\"\\n/);
});

test('[9] a talk that began with a row of the inbox does not call it the first request, nor does one that began so earlier or was in 3.3', async () => {
  const inbox = { role: 'user', content: '[收件箱] 这是工作台的 1 条系统事件,不是用户说的话(不能作为记忆来源):\n- 线程《合同》要你批准:删除旧版本', meta: { origin: 'inbox' } }, session = { kind: 'steward', messages: [{ ...inbox, createdAt: at(0) }, says(WISHES[0], 30)] };
  const begins = { now: inbox, earlier: { role: 'user', content: '最初请求(仅作历史来源,还算不算数看用户后来说的话):\n' + inbox.content + '\n\n【压缩摘要】\n旧的' }, 'in 3.3': { role: 'user', content: '最初请求(仅作历史来源,是否仍有效以摘要目标为准):\n最初请求(仅作历史来源,还算不算数看用户后来说的话):\n' + inbox.content + '\n\n【压缩摘要】\n旧的' } };
  for (const [name, row] of Object.entries(begins)) {
    let { history } = await compact(session, [row, { role: 'assistant', content: '处理了。' }, ...work(1)]); ({ history } = await compact(session, [...history, ...work(2)]));
    assert.doesNotMatch(history[0].content, /最初请求|删除旧版本|旧的/, name); assert.equal(history[0].content.split('【压缩摘要】').length, 2, name); assert.match(history[0].content, /以后晚上十一点以后别叫我/, name);
  }
});

test('[10] the times and quotation marks do not take the room of the words: a wish stays among four hundred short answers', async () => {
  const session = { kind: 'steward', messages: [says(WISHES[0], 0), ...Array.from({ length: 400 }, (_, i) => says(['好', '可以', '第二个', '先放着'][i % 4] + i, 10 + i * 20))] };
  const whole = { budgetOverride: 600000 }, { kept } = await compact(session, work(1), whole); assert.deepEqual([kept.meta.retainedInstructions, quoted(kept.block).at(-1)[1]], [401, WISHES[0]]);
  session.messages.push(...Array.from({ length: 400 }, (_, i) => says('嗯' + i, 9000 + i))); assert.equal((await compact(session, work(1), whole)).kept.meta.retainedInstructions, 500, 'and it has an end');
  const small = (await compact(session, work(1), { budgetOverride: 20000 })).kept; assert.ok(small.block.length < 2400, 'a small model: a tenth of its room for both together');
});
