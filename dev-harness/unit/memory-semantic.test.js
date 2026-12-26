'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { presentPath } = require('../lib/memory-present-path');
const { factory } = presentPath();
test('the requested kind of value must be stated in the visible header', () => {
  const scorer = fs.readFileSync(path.resolve(__dirname, '../../ruyi-workbench/app/src/06ha-semantic-retrieval.js'), 'utf8');
  const compile = vm.runInNewContext(scorer + '\nSemanticRetrieval.windowPolicy.automaticMemoryEvidence;', { require });
  assert.equal(compile('How often is the magazine sent?')({name:'Newsletter',description:'Sent every Monday.'}),false);
  assert.equal(compile('How long does servicing take?')({description:'每隔两个月做一次保养。'}),false);
  assert.equal(compile('How long does servicing take?')({description:'每隔两个月保养一次，每次半小时。'}),true);
  const trays = compile('工作台有几个托盘？');
  assert.equal(trays({description:'A tray holds twelve parts.'}),false);
  assert.equal(trays({description:'The workbench has two metal trays.'}),true);
  assert.equal(compile('How much is lunch?')({description:'午餐每份十五元。'}),true);
  assert.equal(compile('How much is lunch?')({description:'早餐每份十五元。'}),false);
});
test('short questions bind qualifiers and units to the visible answer, without turning adverbial when into a date', () => {
  const scorer = fs.readFileSync(path.resolve(__dirname, '../../ruyi-workbench/app/src/06ha-semantic-retrieval.js'), 'utf8');
  const compile = vm.runInNewContext(scorer + '\nSemanticRetrieval.windowPolicy.automaticMemoryEvidence;', { require });
  for (const [question, yes, no] of [
    ['Is my daughter allergic to dairy?', '女儿对牛奶过敏。', '儿子对牛奶过敏。'],
    ['When does the staging server restart?', '预发环境每周四重启。', '生产服务器每周四重启。'],
    ['哥哥几点出发？', 'My brother departs at 9 am.', 'My sister departs at 9 am.'],
    ['How many days is the rental?', '租期为七天。', '租期为七小时。'],
    ['How many hours will it take?', '大约三个小时。', '大约三个月。'],
    ['How often are payments due?', '每个月缴纳一次。', '三个月后到期。'],
    ['咖啡馆周几营业？', 'Open on Saturdays and Sundays.', 'Open at 8 am.'],
    ['When is the festival?', '每年农历八月十五。', '节日庆典在广场举行。'],
    ['Where is the training?', '培训安排在三楼会议室。', '培训安排在周二下午。'],
    ['What should I wear when cycling?', '骑车要戴头盔。', '骑车要戴什么？'],
    ['木箱里有几把扳手？', 'The crate contains four wrenches.', 'Shipping takes four days.'],
  ]) {
    const allows = compile(question);
    assert.equal(allows({name:'Notes',description:yes}), true, question);
    assert.equal(allows({name:'Notes',description:no}), false, question);
  }
  const allergy = compile('Is my daughter allergic to dairy?');
  assert.equal(allergy({name:"Son's allergies",description:'Allergic to milk.'}), false);
  assert.equal(allergy({name:'Family',description:'My daughter plays tennis. My son is allergic to dairy.'}), false);
});
test('automatic additions require the requested value in the visible bilingual header', () => {
  const scorer = fs.readFileSync(path.resolve(__dirname, '../../ruyi-workbench/app/src/06ha-semantic-retrieval.js'), 'utf8');
  const supports = vm.runInNewContext(scorer + '\nSemanticRetrieval.windowPolicy.automaticMemoryEvidence;', { require });
  const check = (q, text) => supports(q)({ id: 'm2', name: 'Field notes', description: text });
  for (const [q, right, wrong] of [
    ['钥匙押金是多少钱？', 'The refundable deposit is $16.', 'Sixteen keys fit the hook.'],
    ['How long is the ride?', '路上需要四十分钟。', '每天坐地铁，票价四元。'],
    ['Which day is the collection?', '每周四装运。', '总共四个包裹。'],
    ['How often is the filter cleaned?', '每跑三千公里清洗一次。', '过滤器用布包好。'],
    ['这个样本用几个空格缩进？', 'Use 2-space indentation.', 'Indentation is decided in review.'],
    ['试运行时的灯光是多少瓦？', 'The pilot light draws 4 watts.', 'The pilot light runs four hours.'],
    ['What colour is the label?', '标签改用紫色。', '标签有两个角翘起。'],
    ['Who edited the handbook?', 'The handbook was edited by Mina.', 'The editor column is blank.'],
    ['Who donated the violin?', '捐赠人是周宁。', 'The donor was never identified.'],
    ['How often is the filter cleaned?', '每两周清洗一次。', 'Cleaning the filter takes two hours.'],
    ['How many tickets are in the kit?', 'There are four tickets in two drawers.', 'The tickets are kept in two drawers.'],
    ['How many panels and what color are they?', 'There are four panels. All are red.', 'The panels are red.'],
    ['How many people review the form?', '表格需要两位签字。', '表格送审时用两个文件夹。'],
    ['How often is the pump inspected and how long does inspection take?', 'Weekly. Inspection takes two hours.', 'Weekly.'],
    ['How many clips and how many lamps are supplied?', 'Two clips and three lamps.', 'Two clips.'],
    ['Who wrote the guide?', 'Mina wrote the guide.', 'The writer column is blank.'],
    ['Who made the bracket?', 'The bracket was made by Hasan.', 'The maker field was left blank.'],
    ['Who edited the guide?', 'The editor was Ruth.', 'Nobody edited the guide.'],
    ['Who donated the bell?', 'The bell was donated by Taylor.', 'Who donated the bell is still a mystery.'],
    ['How often is the cabinet inspected?', '每周检查两次。', '每次检查前请登记。'],
  ]) {
    assert.equal(check(q, right), true, q);
    assert.equal(check(q, wrong), false, q);
  }
  assert.equal(check('How many tickets are in the kit?', 'The number is unknown. There are no tickets listed.'), false);
  assert.equal(check('How do we launch a brand-new feature?', 'Use a gradual rollout.'), true);
  assert.equal(check('他们把联系电话写在哪儿？', 'They left the phone number in the guest book.'), true);
  assert.equal(check('请提几点整理会议记录的建议。', '建议按主题分组。'), true);
  assert.equal(check('还记得我们这几天聊的花园设计吗？', '花坛和步道应留白。'), true);
  assert.equal(check('运费是多少钱？', 'x'.repeat(160) + ' 12 euros'), false);
  for (const [prefix, rest] of [['$12','.75'], ['$123',',000.00'], ['$9',' million'], ['￥15','万'], ['$１２','.７５'], ['$12',' 500'], ['$12\u202f','500']]) {
    const amountAtCap = 'x'.repeat(159 - prefix.length) + ' ' + prefix;
    assert.equal(check('运费是多少钱？', amountAtCap + rest), false, prefix + rest);
    assert.equal(check('运费是多少钱？', amountAtCap + '.'), true, prefix);
    const clippedTitle = 'x'.repeat(119 - prefix.length) + ' ' + prefix;
    assert.equal(supports('运费是多少钱？')({ id: 'x', name: clippedTitle, description: '' }), false, 'title ' + prefix);
  }
  assert.equal(supports('How much did it cost?')({ id: 'x', name: 'Fare: $20', description: '' }), true);
  assert.equal(supports('How much did it cost?')({ id: 'x', name: '', coreSummary: '$20', description: '' }), false);
});
test('automatic additions bind the requested cross-language attribute to an asserted value', () => {
  const scorer = fs.readFileSync(path.resolve(__dirname, '../../ruyi-workbench/app/src/06ha-semantic-retrieval.js'), 'utf8');
  const supports = vm.runInNewContext(scorer + '\nSemanticRetrieval.windowPolicy.automaticMemoryEvidence;', { require });
  const check = (q, description, name = 'Log') => supports(q)({id:'m2', name, description});
  for (const [question, positive, negative] of [
    ['封面板有多厚？', 'The cover is 3 mm thick.', 'A 6 mm screw holds the cover in place.'],
    ["What's its thickness?", '面板厚度约为三毫米。', '面板宽3毫米，旁边放了一块厚木板。'],
    ["What's the panel's thickness?", '面板厚三毫米。', '面板深三毫米。'],
    ['What thickness is the cover?', '盖子是三毫米厚。', '一副厚手套能盖住六厘米的裂缝。'],
    ['What is the width of the stand?', '宽度为5厘米。', '厚度为5厘米。'],
    ['通行证押金一共多少钱？', 'They took a $15 refundable deposit.', 'The pass price is $15. A deposit is required.'],
    ['What deposit do I need to leave?', '押金是六十元。', '门票60元，押金另付。'],
    ['What do they collect as a deposit?', 'The badge is returned after checkout.', 'Badges are worn on Thursdays.'],
    ['租工具是哪一年开始的？', 'We started last year.', 'We started in March.'],
    ['Which month did we move?', '我们八月搬家。', '我们周五搬家。'],
    ['哪一天开始放映？', 'The first screening is on May 3.', 'The archive opened in 2018.'],
    ['谁送的砂锅？', 'Mara gave us the pot.', 'Mara repaired the pot.'],
    ['Who stitched the seat cover?', '座套是邻居亲手缝的。', '邻居把缝好的座套挂在墙上。'],
    ['Who established the limit?', '要求是设备组定的。', '设备组把现有限值抄在门上。'],
    ['从哪家店买的？', 'We bought the shade from Bell Hardware.', 'The stand was left beside Bell Hardware.'],
    ['标签用哪种字体？', 'The typeface is Futura.', 'The cultivar is Futura.'],
    ['Which variety did we select?', '记录里品种名为安平。', '样签的字体名为安平。'],
    ['How late can we enter?', '最晚十二点。', '周一走北门。'],
    ['标签板是什么材料做的？', 'The plate is made of polycarbonate.', 'A steel shelf holds the plate.'],
    ['What is the temperature?', '温度为六十度。', '记录上只写容量60毫升。'],
    ['How many screws of what size are required?', 'Two screws. Size M.', 'Size M.'],
    ['What is the length of the concert?', '整场演出持续九十分钟。', '演出的舞台宽二十米。'],
    ['密码长度是多少？', 'Use a minimum of 12 characters.', 'The service costs $12.'],
    ['What is the capacity of the auditorium?', '礼堂可容纳八十人。', '话筒电池容量为3000 mAh。'],
    ['What is the capacity of the battery?', '额定容量是6800 mAh。', '可容纳十人。'],
    ['Which day did the group meet?', 'It was on Mar. 3rd.', 'Marching 10 miles was exhausting.'],
    ['How thick is the lid?', 'It is one inch thick.', 'They bought a one inch screw.'],
    ['Who repaired the spade?', 'My sister repaired the spade.', 'Someone repaired the spade.'],
  ]) {
    assert.equal(check(question, positive), true, question + ' should accept ' + positive);
    assert.equal(check(question, negative), false, question + ' should reject ' + negative);
  }
  assert.equal(check('How thick is it?', '3 mm', 'Cover thickness'), true);
  assert.equal(check('How thick is it?', '3 mm', 'Cover width'), false);
  assert.equal(check('How thick is it?', 'Is it 3 mm thick?'), false);
  assert.equal(check('How thick is it?', 'It is 3 mm thick. Any questions?'), true);
  assert.equal(check('What is the viscosity of the mixture?', '混合液放在三号桶里。'), false);
  assert.equal(check('What is the viscosity of the mixture?', '混合液放在三号桶里。', 'Viscosity'), false);
  assert.equal(check('What is the viscosity of the mixture?', 'Viscosity is measured daily.'), false);
  assert.equal(check('What is the viscosity of the mixture?', 'Viscosity: 1300 cP.'), true);
  assert.equal(check('What is the viscosity of the mixture?', '1300 cP.', 'Viscosity'), true);
  assert.equal(check('What is the reason for the change?', '原来的皮带太松。'), true);
  assert.equal(check('How late did we arrive?', '比约定晚十分钟。'), true);
  assert.equal(check('What is the location of the workshop?', '工作坊位于人民路三十号。'), true);
  assert.equal(check('How much is the deposit?', 'No deposit is required.'), true);
  assert.equal(check('How much does the permit cost?', 'No deposit is required.'), false);
  assert.equal(check('What is the species of the sample?', 'The species is Salvia officinalis.'), true);
  assert.equal(check('I met the engineer who repaired the winch.', '那位机械师有十年工作经验。'), true);
});
function fixture(score) {
  const entries = [{ id: 'a' }, { id: 'rule-fill' }, { id: 'b' }, { id: 'legacy-vector' }], fillKeys = new Set(['rule-fill']);
  const calls = [];
  const host = { fallback: () => ({ entries, fillKeys }), enabled: () => true, lexical: () => [{ entry: entries[0], shared: 1 }, { entry: entries[2], shared: 1 }], key: entry => entry.id, text: entry => entry.id, score: async (query, texts, options) => { calls.push({ query, texts, options }); return score; } };
  return { entries, fillKeys, calls, ...factory.create(host) };
}
test('disabled memory semantic path does not prepare or encode', async () => {
  const f = fixture({ status: 'ready', scores: [1, 0] }); const result = await f.rank(f.entries, 'query', 4, { semanticRetrievalV1: false });
  assert.equal(result.entries, f.entries); assert.equal(result.semantic.status, 'disabled'); assert.equal(f.calls.length, 0);
});
test('a disabled or empty send still revalidates authority before returning the baseline', async () => {
  for (const [config, query] of [[{ semanticRetrievalV1: false }, 'query'], [{}, '  ']]) {
    const f = fixture({ status: 'ready', scores: [1, 0] });
    await assert.rejects(f.rank(f.entries, query, 4, config, { scopeId: 's', check: async phase => { if (phase === 'finish') throw Error('memory_semantic.stale'); } }), /memory_semantic.stale/);
    assert.equal(f.calls.length, 0);
  }
});
test('an empty library or an empty question is not needed, and nothing is scored', async () => {
  for (const [library, query, limit] of [[[], 'query', 4], [null, '', 4], [null, '   ', 4], [null, 'query', 0]]) {
    const f = fixture({ status: 'ready', scores: [1, 0] });
    const result = await f.rank(library || f.entries, query, limit, {});
    assert.equal(result.semantic.status, 'not-needed', JSON.stringify([library, query, limit]));
    assert.equal(result.entries, f.entries); assert.equal(f.calls.length, 0);
  }
});
// RUYI_DISABLE_SEMANTIC=1 makes method() null. There is no second search for that case: the keyword list and "disabled".
test('with no model selected both a send and a search answer disabled with the keyword list, and nothing is scored', async () => {
  const off = presentPath({ SemanticRuntimeTransportProof: { method: () => null } });
  const entries = [{ id: 'a' }, { id: 'b' }]; let scored = 0;
  const memory = off.factory.create({ fallback: () => ({ entries, fillKeys: new Set() }), enabled: () => true,
    lexical: () => entries.map(entry => ({ entry, shared: 1, score: 10 })), key: entry => entry.id, text: entry => entry.id,
    score: async () => { scored++; return { status: 'ready', scores: [0, 1], modelFingerprint: 'm', admission: { policyId: 'p', accepted: [false, true] } }; } });
  const sent = await memory.rank(entries, 'query', 4, {});
  assert.equal(sent.semantic.status, 'disabled'); assert.equal(sent.entries, entries);
  const phases = [];
  const found = await memory.search(entries, 'query', 4, {}, { scopeId: 's', check: async phase => phases.push(phase) });
  assert.equal(found.semantic.status, 'disabled'); assert.deepEqual(Array.from(found.entries, entry => entry.id), ['a', 'b']);
  assert.deepEqual(phases, ['start', 'finish']); assert.equal(scored, 0);
});
test('availability, timeout and truncated results preserve the entire previous ranking', async () => {
  for (const status of ['unavailable', 'loading', 'timeout', 'overloaded', 'partial', 'truncated', 'disabled']) {
    const f = fixture({ status, scores: [null, null] }); const checks = [];
    const result = await f.rank(f.entries, 'query', 4, {}, { scopeId: 's', check: async phase => checks.push(phase) });
    assert.equal(f.calls.length, 1, status); assert.equal(result.semantic.status, status);
    assert.equal(result.entries, f.entries); assert.equal(result.fillKeys, f.fillKeys); assert.equal(checks[0], 'start'); assert.ok(checks.slice(1).length && checks.slice(1).every(phase => phase === 'finish'), status);
  }
});
test('authority or revision failures never return a fallback ranking', async () => {
  const f = fixture({ status: 'unavailable', scores: [null, null] });
  await assert.rejects(f.rank(f.entries, 'query', 4, {}, { scopeId: 's', check: async phase => { if (phase === 'finish') throw Object.assign(Error('work_data.key_unavailable'), { code: 'work_data.key_unavailable' }); } }), /work_data.key_unavailable/);
});
test('memory source guard reaches the scorer and blocks encode after asynchronous preparation', async () => {
  const entries = [{ id: 'a' }, { id: 'b' }]; let current = true, encoded = 0, scoreCalls = 0;
  const rank = factory.create({
    fallback: () => ({ entries, fillKeys: new Set() }), enabled: () => true,
    lexical: () => entries.map(entry => ({ entry, shared: 1 })), key: entry => entry.id, text: entry => entry.id,
    score: async (query, texts, options) => {
      scoreCalls++; assert.equal(typeof options.beforeEncode, 'function');
      await Promise.resolve(); current = false;
      await options.beforeEncode(); encoded++;
      return { status: 'ready', scores: [1, 0], modelFingerprint: 'model' };
    },
  }).rank;
  await assert.rejects(rank(entries, 'query', 2, {}, { scopeId: 's', check: async () => {
    if (!current) throw Object.assign(Error('privacy.source_revoked'), { code: 'privacy.source_revoked' });
  } }), { code: 'privacy.source_revoked' });
  assert.equal(scoreCalls, 1); assert.equal(encoded, 0);
});
test('a send reorders the keyword hits by their score, keeps every entry and puts the rule fills after them', async () => {
  const present = presentPath(), scorer = present.scorer(text => /two/.test(text) ? 0.9 : 0.1);
  const entries = [{ id: 'a', text: 'needle one' }, { id: 'rule-fill', text: 'rule' }, { id: 'b', text: 'needle two' }], fillKeys = new Set(['rule-fill']);
  const memory = present.factory.create({ fallback: () => ({ entries, fillKeys }), enabled: () => true, budgetSafe: () => true,
    lexical: () => [{ entry: entries[0], shared: 1 }, { entry: entries[2], shared: 1 }], key: entry => entry.id, text: entry => entry.text,
    searchText: entry => entry.text, score: scorer.score, prime: scorer.prime });
  assert.equal((await memory.prime(entries)).status, 'ready');
  const result = await memory.rank(entries, 'needle', 3, {}, { scopeId: 'project-a', check: async () => {} });
  assert.equal(result.semantic.status, 'reranked'); assert.equal(result.semantic.automaticCandidates, false);
  assert.deepEqual(Array.from(result.entries, entry => entry.id), ['b', 'a', 'rule-fill']);
  assert.deepEqual(Array.from(result.fillKeys), ['rule-fill']);
});
test('a search never calls failed or unadmitted encoding complete', async () => {
  const entries = [{ id: 'header' }];
  for (const scored of [{ status: 'timeout', scores: [null], coverage: { cached: 0, total: 1, complete: false } }, { status: 'unavailable', scores: [null] }]) {
    const search = factory.create({ enabled: () => true, lexical: () => [], key: entry => entry.id, text: entry => entry.id, score: async () => scored }).search;
    const result = await search(entries, 'query', 20, {}, { scopeId: 's' });
    assert.equal(result.semantic.status, scored.status === 'ready' ? 'partial' : scored.status);
    assert.equal(result.semantic.coverage.complete, false); assert.equal(result.entries.length, 0);
  }
});
test('a search names its bounded first-header selection', async () => {
  const entries = Array.from({ length: 140 }, (_, i) => ({ id: 'h' + i }));
  const search = factory.create({ enabled: () => true, lexical: () => [], key: entry => entry.id, text: entry => entry.id,
    score: async (_query, texts) => ({ status: 'timeout', scores: texts.map(() => null) }) }).search;
  const result = await search(entries, 'query', 20, {}, { scopeId: 's' });
  const coverage = result.semantic.coverage;
  assert.deepEqual([coverage.selection, coverage.candidateHeaders, coverage.selectedHeaders, coverage.omittedHeaders, coverage.complete],
    ['first-128-eligible-headers', 140, 128, 12, false]);
});
