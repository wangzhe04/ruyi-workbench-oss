'use strict';
// Live talk: "stop", the name, an echo, yes and no. The odd spellings are what the local recognizers really wrote for a spoken 停 and 如意 (synthetic voice, 2026-12-31).
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
let words;
before(async () => { words = await import(pathToFileURL(path.resolve(__dirname, '../../ruyi-workbench/app/public/js/talk-words.js')).href); });
const RUYI = { name: '如意', sounds: { signs: ['如茹儒乳入汝', '意义艺易一忆亿益议医'], latin: 'ruyi' } };

test('stop is stop only when it is the whole utterance, also in the spellings of the recognizer', () => {
  for (const text of ['停。', '停', '停停停！', '听停停', '停一下', '停下来', '停下', '先停', '先停一下', '停吧', '暂停。', '稍等一下', '别念了。', '别说了', '不要念了', '闭嘴', '安静一下', '等一下', 'Stop.', 'stop stop', 'ストップ', 'Freeze!', 'Hands off',
    '别动。', '先别动。', '都先别动', '别弄了。', '别点了', '别再动了', '别乱动', '不要动', '别写了', '停手。', '住手', "Don't move"]) assert.equal(words.saysStop(text), true, text);
  for (const text of ['停车场在哪', '停机时间是几点', '挺好的', '听得见吗', '听说南京下雨了', '停掉周报那件', '把所有的活都停下', '都停下', '别停', '别删', '不要', 'stop the report', 'what time does it stop', '', '。',
    '别动那个文件夹里的东西', '别动标题', '别点那个按钮', '别写', '住手机里的那张', '等一下午', '助手的名字改一下', '平的那张', '停用这个账号']) { assert.equal(words.saysStop(text), false, text); assert.equal(words.saysStop(text, true), false, text); }
});

test('what the recognizer makes of a stop may be a word as well: it counts alone, and only while something of Ruyi reads aloud or works', () => {
  for (const text of ['停ing。', 'Ting.', '婷。', '婷婷', '平。', '挺', '听一下。', '助手。', 'T.', '别懂。', '别董。', '别走。', '别躲。', 'Ping.', '平ing。']) { assert.equal(words.saysStop(text), false, text); assert.equal(words.saysStop(text, true), true, text); }
  assert.equal(words.nearlyCalledStop('如隐停。', RUYI), true, 'the name with one sign wrong'); for (const text of ['茹意别动', '如影婷。', '如it婷。', '如一婷。']) assert.equal(words.nearlyCalledStop(text, RUYI), true, text);
  for (const text of ['如隐打开日历', '马上停', '停', '如意', '']) assert.equal(words.nearlyCalledStop(text, RUYI), false, text); for (const text of ['如何急停', '如何暂停', '如果停', '如意，不要停', '如意别停']) assert.equal(words.nearlyCalledStop(text, RUYI), false, text);
});

test('the name counts at the beginning, and what sounds like it only before a pause', () => {
  const rest = text => words.calledBy(text, RUYI)?.rest;
  assert.equal(rest('如意，打开日历。'), '打开日历。');
  assert.equal(rest('如意'), '');
  assert.equal(rest('嘿，如意。帮我看一下'), '帮我看一下');
  assert.equal(rest('如意打开日历'), '打开日历');
  assert.equal(rest('茹意，打开日历'), '打开日历');
  assert.equal(rest('Ru yi, open it'), 'open it');
  assert.equal(rest('RUYI'), '');
  for (const text of ['祝你万事如意', '如一既往地好', '如意算盘打得好', '如意的东西', '我说如意，打开日历', '注意，开会了', '汝义不错', 'Ruyiopen', '', '…']) assert.equal(words.calledBy(text, RUYI), null, text);
  assert.equal(words.calledBy('小如意，走', { name: '小如意', sounds: {} }).rest, '走');
  assert.equal(words.calledBy('Nova, go on', { name: 'Nova', sounds: { signs: ['n', 'o', 'v', 'a'], latin: '' } }).rest, 'go on');
  assert.equal(words.calledBy('Novation is good', { name: 'Nova', sounds: {} }), null);
  assert.equal(words.calledBy('如意，走', { name: '' }), null);
});

test('what the loudspeakers have just said is an echo, a lone "stop" never is', () => {
  const read = '三张表合好了，一共 120 行，没有重复单号。停机时间是周五。';
  assert.equal(words.isEcho('一共120行', read), true);
  assert.equal(words.isEcho('三张表合好了一共一百二十行没有重复单号', read), true);
  assert.equal(words.isEcho('停', read), false);
  for (const text of ['120万。', '第三季度的合计是120万。', '第3条。', '多了8%']) assert.equal(words.isEcho(text, '第三季度的合计是一百二十万元，比上个季度多了百分之八。第三条是时间。'), true, text);
  assert.equal(words.numbers('一千两百零五'), '1205'); assert.equal(words.numbers('二〇二六'), '2026');
  assert.equal(words.isEcho('把南京那段写细一点', read), false);
  assert.equal(words.isEcho('一共多少', ''), false);
});

test('yes, no, and "wrong one"', () => {
  for (const text of ['好的。', '可以', '删吧', '删除吧', '确认', '同意', 'OK', 'Go ahead!', '嗯', '发吧', '没问题', '好的删吧', '可以，发吧', '嗯，好的', '对对对', '做吧', '可以做']) { assert.equal(words.saysYes(text), true, text); assert.equal(words.saysNo(text), false, text); }
  for (const text of ['不要', '不删', '先别删', '别发', '算了吧', '不行', '取消', 'No.', "Don't", '不可以']) { assert.equal(words.saysNo(text), true, text); assert.equal(words.saysYes(text), false, text); }
  for (const text of ['好的那就把标题改短', '不要用红色', '可以看看南京吗', '不错', '做好了', '做完了', '是对的']) { assert.equal(words.saysNo(text), false, text); assert.equal(words.saysYes(text), false, text); }
  for (const text of ['不对', '错了', '不是给它的', '先别交', '算了']) assert.equal(words.saysWrong(text), true, text);
  assert.equal(words.saysWrong('不对称的那张图删掉'), false);
});

test('the first sentences', () => {
  assert.equal(words.firstSentences('一。二！三？四。', 3), '一。\n二！\n三？');
  assert.equal(words.firstSentences('没有句号的一行\n第二行', 1), '没有句号的一行');
  assert.equal(words.firstSentences('**\n---\n好了。', 2), '好了。');
  assert.equal(words.firstSentences('', 3), '');
});

test('a question about what nobody can take back', () => {
  for (const text of ['这笔钱是今天给他打，还是明天给他打', 'Should I turn in the application today or tomorrow?', '现在转五十到他卡上吗', '现在转到他账户吗', '转五十吗', '把这笔钱汇给我妈吗', '给老王转500元吗', '发音频给我爸吗', '给老王发', '给他寄过去', 'give Bob 500?', '一并发群里', '合并发了吧', '导出发老王', '整理发群里', '发现金给他', '发音频给他', '把钱打过去', '把钱转过去', '一并发给老王', '合并发送给客户', '导出发给客户', '整理发给老板', '从头发一遍', '把开发的版本发出去', '下单', '转五百给老王', '打五百块给他', '打钱给他', '结账', '把报告交上去', '处理掉', '下架', 'Mail it to Bob', 'ship it', 'wire him 500', 'hand it in', '现在给他打电话吗', '转给财务吗', '归档这几份？', '开放端口吗', '改线上配置？', '投简历吗', '拉黑他吗', '解散这个群？', '缓存清了吗', 'Archive it?', 'Accept the terms?', 'Run the script now?', 'Call him?', '要把旧的那份删掉吗', '现在发送给客户？', '付款方式', 'Submit the form?', '覆盖原来的文件', '要把这封邮件发送给客户吗', '发给王总吗', '这几行删不删', '移除旧的版本', '清理缓存', '给它授权吗', '要汇款吗', '撤销上次的改动', '发吗', 'Remove the old one?', 'Send it to Kim?', 'Reset the branch?', 'Discard the changes?', 'Drop the table?', 'Grant access permission?', 'E-mail it now?', '订哪一班机票', '买哪个套餐', '合同现在签吗', '要不要回复客户', '通知大家吗', '旧的丢掉吗', '停用这个账号？', '允许访问吗', '执行这条命令？', 'Order it now?', 'Cancel the booking?', 'Reply to her?', 'Turn off the firewall?', 'Install the update?', 'Go live today?']) assert.equal(words.isHard(text), true, text);
  for (const text of ['给封面打个分', '打开2026年的文件吗', '给标题换个颜色', '给封面打开阴影', '发现的问题给我讲讲', '整理发现的问题', '发现的问题给我看', '发音准一点', '处理发票这一栏', '开发一个页面', '研发部的那份', '头发短一点', '出发时间写早上', '并发数调到八', '发票放前面', '打开第二个方案给我看', '转成蓝色', '处理第二张表', 'the wired look', '用哪一版？甲 乙', '标题用红色还是蓝色', 'Which colour?', '', '开发用哪个框架', '发现的问题放前面吗', '沙发那张图用大的吗', '合并三张表时按哪一列', '先做哪一件', '标签放左边还是右边', '修订到第几版', 'Which order looks better?']) assert.equal(words.isHard(text), false, text);
});

test('a question as the server keeps it: what it says counts, not what its fields are called', () => {
  const { loadServerInternals } = require('../lib/server-internals'), { normalizeUserQuestions, stewardVoiceMay } = loadServerInternals(['normalizeUserQuestions', 'stewardVoiceMay']);
  const asked = (question, labels) => normalizeUserQuestions([{ question, options: labels.map(label => ({ label })) }]), colour = asked('标题用红色还是蓝色？', ['红色', '蓝色']), old = asked('旧的那份怎么办？', ['留着', '删掉']);
  assert.equal(colour[0].allowOther, true, 'the field that was taken for a word'); assert.equal(words.isHard(colour), false); assert.equal(words.isHard(old), true, 'the word stands in an option');
  assert.equal(stewardVoiceMay({ kind: 'answer', answer: '红色', pending: { questions: colour } }), true); assert.equal(stewardVoiceMay({ kind: 'answer', answer: '留着', pending: { questions: old } }), false); assert.equal(stewardVoiceMay({ kind: 'answer', answer: '可以', pending: { questions: colour } }), false);
});

test('a voice answers no more to the steward than it does on the page: it is one list', () => {
  const { loadServerInternals } = require('../lib/server-internals'), { STEWARD_VOICE_HARD_RE, STEWARD_VOICE_YES_RE } = loadServerInternals(['STEWARD_VOICE_HARD_RE', 'STEWARD_VOICE_YES_RE']);
  assert.equal(STEWARD_VOICE_HARD_RE.source, words.HARD.source); assert.equal(STEWARD_VOICE_HARD_RE.flags, words.HARD.flags); assert.equal(STEWARD_VOICE_YES_RE.source, words.YES.source); assert.equal(STEWARD_VOICE_YES_RE.flags, words.YES.flags);
});

test('what comes after a stop', () => {
  for (const [text, known, left] of [['等一下，把标题改短', false, '把标题改短'], ['停。停。先别发', false, '先别发'], ['停，别念了。', false, ''], ['停', false, ''], ['停车场的那张表', false, '停车场的那张表'], ['把标题改短，停', false, '把标题改短，停'], ['等一下把标题改短', false, '等一下把标题改短'], ['等一下把标题改短', true, '把标题改短'], ['听说你会画图', true, '听说你会画图'], ['别动，那个文件夹我自己来', false, '别动，那个文件夹我自己来'], ['别动那个文件夹', true, '别动那个文件夹'], ['停手，别删', false, '别删'], ['Stop, make it shorter', false, 'make it shorter'], ['', false, '']]) assert.equal(words.afterStop(text, known), left, text);
});

test('a stop that opens the sentence is one, in the middle of it it is not', () => {
  for (const text of ['停，把标题改短', '别动，那个文件夹我自己来', '等一下，先别发', '停。', '别动']) assert.equal(words.stopsFirst(text), true, text);
  for (const text of ['把标题改短，停', '别动那个文件夹', '停车场，左边那个', '停ing，把标题改短', '']) assert.equal(words.stopsFirst(text), false, text);
  for (const text of ['停ing', '听一下']) assert.equal(words.stopsFirst(text, true), true, text);
  for (const text of ['停ing，把标题改短', '听一下，看看有没有杂音', '助手，打开表格']) assert.equal(words.stopsFirst(text, true), false, text + ': what may as well be a word counts only alone');
  assert.equal(words.afterStop('停…把标题改短'), '把标题改短');
  // A stop was heard, and then it went on: the longest one is taken off, and what turns out to be a word is left whole.
  for (const [text, rest] of [['停ing，把标题改短', '把标题改短'], ['停手把表格关掉', '把表格关掉'], ['停下来把表格关掉', '把表格关掉'], ['停车场在哪里', '停车场在哪里'], ['停机时间', '停机时间']]) assert.equal(words.afterStop(text, true, true), rest, text);
});

test('the name behind a sign or two of somebody else, and only when the person called into their talk', () => {
  const ruyi = { name: '如意', sounds: { signs: ['如茹儒', '意义易懿'], latin: 'ruyi' } };
  for (const text of ['天如意帮我把标题改短', '昨天如懿帮我把标题改短']) { assert.equal(words.calledBy(text, ruyi), null, text); assert.deepEqual(words.calledBy(text, { ...ruyi, within: 4 }), { rest: '帮我把标题改短', sure: true }, text); }
  assert.deepEqual(words.calledBy('如易帮我把标题改短', ruyi), { rest: '帮我把标题改短', sure: true }, 'a request right behind it'); assert.equal(words.calledBy('如一既往地支持', ruyi), null);
  assert.equal(words.calledBy('我昨天觉得如意不错', { ...ruyi, within: 4 }), null); assert.equal(words.calledBy('是如意算盘', { ...ruyi, within: 4 }), null);
});

test('a call is sure before a pause or a request; names of one sign, English ones, and words that begin like one', () => {
  const call = (text, name, more = {}) => words.calledBy(text, { name, sounds: {}, ...more });
  assert.equal(call('小木，把标题改短', '小木').sure, true); assert.equal(call('小木再加一行', '小木').sure, true); assert.equal(call('小木屋不错', '小木').sure, false); assert.equal(call('木头贵了', '木').sure, false);
  assert.equal(call('Hiro, stop', 'Hiro').rest, 'stop'); assert.equal(call('hi Nova, go on', 'Nova').rest, 'go on'); assert.equal(call('Joann, are you home?', 'Ann', { within: 4 }), null);
  const ruyi = { sounds: { signs: ['如茹儒', '意义一易懿'], latin: 'ruyi' } }; assert.equal(call('如一既往地好', '如意', { ...ruyi, within: 4 }), null); assert.equal(call('如一再强调', '如意', ruyi), null);
});

test('numbers, written in one way or the other', () => {
  for (const [text, read] of [['1200000', '一百二十万'], ['12.5%', '百分之十二点五'], ['120万元', '合计一百二十万元']]) assert.equal(words.isEcho(text, read), true, text); assert.equal(words.isEcho('两个', '合计12个'), false); assert.equal(words.isEcho('3.5万', '合计35万元'), false); assert.equal(words.isEcho('3.5万', '合计三点五万元'), true);
});

test('what nobody takes back, in words that were missing', () => {
  for (const text of ['传给客户', '把合同传出去', '把合同传至客户群', '给客户传一份合同', '把合同传群里', '把照片传到群里', '销户', '卖出所有股票', '把合同传真给他', '给小王开通管理员', 'post the announcement', 'make Alice an admin', 'sell it all']) assert.equal(words.isHard(text), true, text); assert.equal(words.saysYes('Go for it'), true); assert.equal(words.isHard('这个卖点写得更短'), false);
});

test('a file name is written, not spoken', () => {
  for (const [said, is] of [['把报告发到report点xlsx里。', '把报告发到report.xlsx里。'], ['打开 budget2026 点 PDF', '打开 budget2026.PDF'], ['看一下index点html和a点b', '看一下index.html和a点b'], ['8点mdash', '8点mdash'], ['下午3点开会', '下午3点开会']]) assert.equal(words.written(said), is);
});
