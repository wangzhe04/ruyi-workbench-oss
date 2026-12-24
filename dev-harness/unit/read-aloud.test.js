'use strict';
// 朗读回答(public/js/read-aloud.js)的纯函数:念什么、怎么念、用哪把声音。按钮、停、换线程在 read-aloud.browser.e2e.js。
const { test } = require('node:test'), assert = require('node:assert/strict');
const path = require('node:path'), { pathToFileURL } = require('node:url');
const load = () => import(pathToFileURL(path.resolve(__dirname, '../../ruyi-workbench/app/public/js/read-aloud.js')).href);

const text = value => ({ nodeType: 3, nodeValue: value, textContent: value });
function n(spec, ...content) {
  const [, tag, cls] = /^(\w+)(?:\.(.+))?$/.exec(spec), childNodes = content.map(child => (typeof child === 'string' ? text(child) : child));
  return { nodeType: 1, tagName: tag.toUpperCase(), childNodes, children: childNodes.filter(child => child.nodeType === 1), hidden: false, open: false,
    attributes: { class: (cls || '').replaceAll('.', ' ') }, getAttribute(name) { return this.attributes[name] ?? null; },
    get textContent() { return childNodes.map(child => child.textContent).join(''); } };
}
const say = { code: () => '[代码]', chart: () => '[图]', table: rows => `[表 ${rows} 行]`, image: alt => `[图片 ${alt}]` };

test('numbers, dates and signs are turned into what a voice reads correctly', async () => {
  const { spokenText } = await load();
  const zh = {
    '合计 1,234,567.50 元，比上月 -3.5%': '合计 1234567.50 元，比上月 负3.5%',
    '2026-03-05 到 2026-12-24': '2026年3月5日 到 2026年12月24日',
    '¥1,200.00、-¥500、¥3.5万、￥80元': '1200.00元、负500元、3.5万元、80元',
    '$30 和 US$1,200万，HK$88': '30美元 和 1200万美元，88港元',
    '3~5 天，50%–60%': '3到5 天，50%到60%',
    '合计：-500元，5×3，x ≥ 5': '合计：负500元，5乘3，x 大于等于 5',
  };
  for (const [seen, heard] of Object.entries(zh)) assert.equal(spokenText(seen, 'zh'), heard);
  assert.equal(spokenText('Total $1,234.50 on 2026-03-05, 3–5 days, -7 degrees', 'en'), 'Total $1234.50 on March 5, 2026, 3 to 5 days, minus 7 degrees');
  // 看着像、其实不是的,原样留着
  for (const same of ['版本 3.2.0，10:30，电话 010-12345678', '第 2026-13-45 号', '编号 A-17，比分 3-5', '一、二、三', 'A$30', 'C# 和 F#']) assert.equal(spokenText(same, 'zh'), same);
});
test('a wrong direction or sign is never heard: ranges, comparisons, minus, yes and no', async () => {
  const { spokenText } = await load();
  const zh = {
    '$5-$10，¥100-¥200，¥3,000~5,000': '5到10美元，100到200元，3000到5000元',
    '$1.2万亿、¥3百万、$5M、NT$500': '1.2万亿美元、3百万元、5百万美元、500新台币',
    '周一~周五，3万~5万，-5~-3℃，2026-03-05~2026-03-08': '周一到周五，3万到5万，负5到负3℃，2026年3月5日到2026年3月8日',
    '10-15 天，3月5日-8日，~5 天，2026-03': '10到15 天，3月5日到8日，约5 天，2026年3月',
    '响应 <= 200，x >= 5，a != b': '响应 小于等于 200，x 大于等于 5，a 不等于 b',
    '利润为-500元，同比增长-3.5%': '利润为负500元，同比增长负3.5%',
    '导出 ✅，打印 ❌，支持 ×': '导出 打勾，打印 打叉，支持 打叉', '从 5→3，5%→3%': '从 5到3，5%到3%', '推荐度 ⭐⭐⭐': '推荐度 3 颗星', '⬆️5% / ⬇️3%': '上升 5% / 下降 3%', '10^6，10^-3': '10的6次方，10的负3次方',
  };
  for (const [seen, heard] of Object.entries(zh)) assert.equal(spokenText(seen, 'zh'), heard);
  assert.equal(spokenText('$5-$10, x <= 5, ~5 days, print ❌', 'en'), '$5 to $10, x at most 5, about 5 days, print cross');
});
test('no sign, range or trend is invented where the page has none', async () => {
  const { spokenText } = await load();
  // 复审时抓到的:短横多半是连接号或破折号,~ 是语气,箭头和 📈 是装饰
  for (const same of ['张三 - 3 件', '销售额 - 500 万元', '10 - 15 人', '方案-1，附件-3，合同-001，报告-2026.xlsx', '- 5 个文件', 'Q3 - 5 items']) assert.equal(spokenText(same, 'zh'), same);
  const zh = { '¥1,200 -5%': '1200元 负5%', '¥500 - 3 天内付清': '500元 - 3 天内付清', '¥100 - ¥50 = ¥50': '100元 减 50元 = 50元', '总价 ¥500-2026年3月': '总价 500元-2026年3月',
    '好的~我来看看': '好的，我来看看', '约~5天': '约5天', '📈 销售趋势': '销售趋势', '⬇️ 下载地址': '下载地址', '🔺 重点': '重点', '1、✅ 完成': '1、完成', '⭐ 重点': '重点', '1️⃣ 第一步': '1 第一步',
    'x<y，a > b': 'x小于y，a 大于 b', '用<br>换行': '用 br 换行', '长×宽': '长乘宽' };
  for (const [seen, heard] of Object.entries(zh)) assert.equal(spokenText(seen, 'zh'), heard);
});
test('a condition keeps its ">", and only real quote signs are left out', async () => {
  const { spokenText, visibleText, speechChunks } = await load();
  // 修前:行首的 > 一律当成引用去掉,「>100 万元 → 总经理」念成「100 万元」
  assert.equal(spokenText('>100 万元', 'zh'), '大于100 万元');
  assert.equal(spokenText('>=60 分为及格\n<60 分补考', 'zh').replace(/\s+/g, ' '), '大于等于60 分为及格 小于60 分补考');
  assert.equal(spokenText('> 5 days', 'en'), 'greater than 5 days');
  const cells = (tag, ...texts) => n('tr', ...texts.map(text => n(tag, text)));
  const heard = speechChunks(visibleText(n('div', n('table', cells('th', '金额', '审批人'), cells('td', '≤100 万元', '部门经理'), cells('td', '>100 万元', '总经理'))), say)).map(part => part.text).join(' ');
  assert.match(heard, /小于等于100 万元，审批人 部门经理/); assert.match(heard, /大于100 万元，审批人 总经理/);
  assert.match(speechChunks(visibleText(n('div', n('p', n('strong', '>500 万元'), ' 须报董事会')), say))[0].text, /^大于500 万元/);
  // 按原文画的长回答里,行首的 > 才是引用
  assert.equal(visibleText(n('div.bubble.plain', '> 引用的话\n>> 再引一层\n| 金额 | >100 |'), say), '引用的话\n再引一层\n 金额，>100');
});
test('a sum is not a range, and a hexadecimal number is no multiplication', async () => {
  const { spokenText } = await load();
  assert.equal(spokenText('$1,200 - $800 = $400', 'en'), '$1200 minus $800 = $400');
  assert.equal(spokenText('¥1,200-¥800 = ¥400，$5-$10', 'zh'), '1200元 减 800元 = 400元，5到10美元');
  // 等号后面不是数，就是在给一段价格起名字
  assert.equal(spokenText('¥0-¥100 = 低档，¥100-¥200 = 2 档', 'zh'), '0到100元 = 低档，100到200元 = 2 档');
  assert.equal(spokenText('$10-$20 = cheap, $20-$30 = 5% off', 'en'), '$10 to $20 = cheap, $20 to $30 = 5% off');
  assert.equal(spokenText('¥100-¥200 = 10积分，¥200-¥300 = 1 张券', 'zh'), '100到200元 = 10积分，200到300元 = 1 张券');
  assert.equal(spokenText('$50-$100 = 2 points', 'en'), '$50 to $100 = 2 points');
  // 前面的比后面的大、得数是负的、连着减，都是算式
  assert.equal(spokenText('¥1,200-¥800 = 约¥400', 'zh'), '1200元 减 800元 = 约400元');
  assert.equal(spokenText('¥5万-¥8000 = 42000', 'zh'), '5万元 减 8000元 = 42000');
  assert.equal(spokenText('¥1,200-¥800-¥100 = ¥300', 'zh'), '1200元 减 800元 减 100元 = 300元');
  assert.match(spokenText('$1,200 - $1,500 = -$300', 'en'), /^\$1200 minus \$1500 = /);
  assert.equal(spokenText('¥1,200-¥1,500 = ¥-300', 'zh').split(' = ')[0], '1200元 减 1500元');
  assert.equal(spokenText('¥1,000+¥200-¥300 = ¥900', 'zh'), '1000元+200元 减 300元 = 900元');
  assert.match(spokenText('¥500 + ¥100 − ¥150 = ¥450', 'zh'), /100元 减 150元 = 450元$/);
  assert.match(spokenText('3×¥100-¥150 = ¥150', 'zh'), /100元 减 150元 = 150元$/);
  assert.equal(spokenText('1200-¥800 = 400', 'zh'), '1200 减 800元 = 400');
  assert.equal(spokenText('-¥100-¥200 = -¥300', 'zh'), '负100元 减 200元 = 负300元');
  assert.equal(spokenText('$50 + $5 - $10 = $45', 'en'), '$50 + $5 minus $10 = $45');
  // 算不出来的是给一段价格起名字、定个数
  assert.equal(spokenText('¥0-¥100 = (1) 低档，¥100-¥200 = (2 档)', 'zh'), '0到100元 = (1) 低档，100到200元 = (2 档)');
  assert.doesNotMatch(spokenText('$10-$20-$30 = 3 tiers', 'en'), /^\$10 minus \$20 minus/);
  const long = performance.now(); spokenText('¥1-'.repeat(8000) + '¥1', 'zh'); assert.ok(performance.now() - long < 1500);
  assert.equal(spokenText('光速 3.0x10^8', 'zh'), '光速 3.0乘10的8次方');
  assert.equal(spokenText('错误 0x80070005，10x20，0x1F', 'zh'), '错误 0x80070005，10乘20，0x1F');
});
test('addresses, long identifiers and marks are not spelled out', async () => {
  const { spokenText } = await load();
  assert.equal(spokenText('见 https://example.com/a?b=1，或 C:\\Users\\me\\报告.xlsx。', 'zh'), '见 链接，或 报告.xlsx。');
  // 网址和路径后面紧跟着的话、路径里的空格都不能把正文吃掉
  assert.equal(spokenText('详见https://example.com/r然后告诉我；https://a.com,继续；https://a.com/x（见附件）', 'zh'), '详见链接然后告诉我；链接,继续；链接（见附件）');
  assert.equal(spokenText('已把 C:\\work\\in 里的文件移到 out\\done。', 'zh'), '已把 in 里的文件移到 out done。');
  assert.equal(spokenText('D:\\项目 里共 12 个，见 logs\\err.txt；在 C:\\Users\\me\\Desktop\\ 目录；C:\\ 满了', 'zh'), '项目 里共 12 个，见 logs err.txt；在 Desktop 目录；C 盘 满了');
  assert.equal(spokenText('475cd4d1234567890abcdef 与 123e4567-e89b-12d3-a456-426614174000', 'zh'), '一串编号 与 一串编号');
  assert.equal(spokenText('✅ 完成 🎉 snake_case `x`', 'zh'), '完成 snake case x');
  // 开头的尖括号会让 Windows 的声音整句不出声
  for (const risky of ['<div> 标签', 'a && b', '3 < 5', '<speak>']) assert.doesNotMatch(spokenText(risky, 'zh'), /[<>&]/);
});
test('text is handed over in short sentences, each in its own language', async () => {
  const { speechChunks } = await load();
  assert.deepEqual(speechChunks('你好。这是 1.5 倍。\nVersion 3.2.0 is out.\n---\n2026'), [
    { text: '你好。这是 1.5 倍。', language: 'zh' }, { text: 'Version 3.2.0 is out.', language: 'en' }, { text: '2026', language: '' }]);
  const long = speechChunks('一二三四五六七八九，'.repeat(60));
  assert.ok(long.length > 3 && long.every(chunk => chunk.text.length <= 160 && chunk.text.endsWith('，')), 'cut at a comma, never longer than 160');
  assert.equal(long.map(chunk => chunk.text).join(''), '一二三四五六七八九，'.repeat(60), 'nothing is lost');
  assert.equal(speechChunks('无标点'.repeat(200)).map(chunk => chunk.text).join(''), '无标点'.repeat(200));
  assert.deepEqual(speechChunks('。。。\n——\n'), []);
});
test('a few foreign letters do not change the language of a line', async () => {
  const { spokenLanguage } = await load();
  assert.deepEqual(['请参考《君の名は》的海报风格，把主色改成蓝色。', '约翰・史密斯', 'これはペンです。', 'カメラ', '안녕하세요 여러분', '用 Python 写', 'ok', '123'].map(spokenLanguage), ['zh', 'zh', 'ja', 'ja', 'ko', 'zh', 'en', '']);
});
test('file names belong to the answer although the page draws them as buttons', async () => {
  const { visibleText } = await load(), picture = n('button.chat-file-link.chat-image', n('img')); picture.dataset = { alt: '走势' };
  assert.equal(visibleText(n('p', '已生成 ', n('button.chat-file-link', '销售报告.xlsx'), '，请查收。', n('button.copy-code', '复制')), say), '已生成 销售报告.xlsx，请查收。');
  assert.equal(visibleText(n('p', '看图', picture), say).trim(), '看图 [图片 走势]');
  assert.equal(visibleText(n('p', n('del', '1200'), ' 980 元'), say).trim(), '980 元', 'a struck price is not read as a valid one');
});
test('a very long answer is drawn as plain text and still keeps its lines', async () => {
  const { visibleText, speechChunks } = await load();
  const heard = visibleText(n('div.bubble.plain', '第一行\n\n| 门店 | 金额 |\n|---|---|\n| 青浦 | 100 |\n```js\nconst SECRET = 1;\n```\nLast line.'), say);
  assert.match(heard, /^第一行\n/); assert.match(heard, /青浦，100/); assert.match(heard, /\[代码\]/); assert.doesNotMatch(heard, /SECRET|---/);
  assert.deepEqual([...new Set(speechChunks(heard).map(chunk => chunk.language))], ['zh', 'en']);
});
test('only what is visible in the answer is read', async () => {
  const { visibleText } = await load();
  const hidden = n('p', '藏着的'); hidden.hidden = true;
  const aria = n('span', '图标'); aria.attributes['aria-hidden'] = 'true';
  const closed = n('details', n('summary', '更多'), n('p', '折叠着的')), open = n('details', n('summary', '展开'), n('p', '看得见的')); open.open = true;
  const root = n('div.bubble.md', n('h2', '结论'), n('p', '共 ', n('strong', '3'), ' 项', n('button.copy-code', '复制')), n('pre', n('code', 'rm -rf x')), n('div.mermaid-block', 'graph TD'),
    n('details.privacy-copy-options', n('summary', '⋯'), n('button', '复制原文')), hidden, aria, closed, open, n('ol', n('li', n('p', '第一')), n('li', '第二')));
  assert.equal(visibleText(root, say), '结论\n共 3 项\n[代码]\n[图]\n更多\n展开\n看得见的\n1、第一\n2、第二');
  const gone = n('p', '样式藏起来的'); gone.checkVisibility = () => false;
  assert.equal(visibleText(n('div', gone, n('p', '在')), say), '在');
});
test('a small table is read with its headings, a long one is only announced', async () => {
  const { visibleText } = await load();
  const table = rows => n('table', n('thead', n('tr', n('th', '门店'), n('th', '金额'))), n('tbody', ...Array.from({ length: rows }, (_, i) => n('tr', n('td', `店${i + 1}`), n('td', `${i + 1}00`)))));
  assert.equal(visibleText(table(2), say), '店1，金额 100\n店2，金额 200');
  assert.equal(visibleText(table(9), say), '门店，金额\n[表 9 行]');
});
test('thinking, tool cards and the words of the user are no part of the answer', async () => {
  const { answerBubbles, visibleText } = await load();
  const row = n('article.message.assistant', n('div.avatar'), n('div.msg-main', n('div.msg-head', '模型'), n('details.thinking', n('div.bubble', '想法')),
    n('div.turn-narrative', n('div.bubble.md', '先看一眼。'), n('details.tool-card', n('div.bubble', '工具')), n('div.turn-segment.narrative-steer', n('div.bubble', '插话')), n('div.bubble.md', '好了。')),
    n('div.msg-error', '出错'), n('div.usage-line', '1,000 tokens'), n('div.msg-actions', '复制')));
  assert.deepEqual(answerBubbles(row).map(node => visibleText(node, say)), ['先看一眼。', '好了。']);
  assert.deepEqual(answerBubbles(null), []);
});
test('only a voice of this computer is ever picked', async () => {
  const { pickVoice } = await load();
  const v = (voiceURI, lang, localService, more = {}) => ({ voiceURI, name: voiceURI, lang, localService, ...more });
  const online = v('Xiaoxiao Online (Natural)', 'zh-CN', false, { default: true }), huihui = v('Huihui', 'zh-CN', true), tracy = v('Tracy', 'zh-HK', true), zira = v('Zira', 'en-US', true);
  assert.equal(pickVoice([online, tracy, huihui, zira], 'zh'), huihui, 'Mandarin before Cantonese, never the online one');
  assert.equal(pickVoice([online, tracy, huihui, zira], 'zh', 'Tracy'), tracy, 'the choice of the user');
  assert.equal(pickVoice([online, huihui], 'zh', online.voiceURI), huihui, 'an online voice cannot be chosen either');
  assert.equal(pickVoice([huihui, zira], 'en', 'Huihui'), zira, 'a choice counts only for its own language');
  assert.equal(pickVoice([online, huihui], 'en'), huihui, 'a Chinese voice can read English');
  assert.equal(pickVoice([tracy, huihui], 'en', 'Huihui'), huihui, 'and it is the voice the user chose');
  assert.equal(pickVoice([online, zira], 'zh'), null, 'an English voice cannot read Chinese');
  assert.equal(pickVoice([online], 'zh'), null); assert.equal(pickVoice([v('x', 'zh-CN', undefined)], 'zh'), null, 'unknown counts as online');
  assert.equal(pickVoice([huihui], 'ja'), null); assert.equal(pickVoice([], ''), null);
});
test('broken or foreign settings fall back to automatic and normal speed', async () => {
  const { readAloudPrefs } = await load(), store = value => ({ getItem: () => value });
  assert.deepEqual(readAloudPrefs(store('{"voice":"Huihui","rate":1.5}')), { voice: 'Huihui', rate: 1.5 });
  for (const bad of [null, '', '{', '[]', 'null', '{"voice":3,"rate":99}']) assert.deepEqual(readAloudPrefs(store(bad)), { voice: '', rate: 1 });
  assert.deepEqual(readAloudPrefs({ getItem() { throw new Error('denied'); } }), { voice: '', rate: 1 });
});

test('an answer that has just ended gets one button, beside "Copy" if that row is there already', async () => {
  const page = require('../lib/page-dom').installPage(), { offerReadAloud } = await load();
  const session = { id: 's', messages: [{ role: 'user', content: 'a' }, { role: 'assistant', content: 'b', turnSeq: 1 }] };
  for (const [name, bars] of [['no row yet', 0], ['the row of the finished turn', 1]]) {
    const main = page.document.createElement('div');
    if (bars) { const bar = main.appendChild(page.document.createElement('div')); bar.className = 'msg-actions'; bar.appendChild(page.document.createElement('button')); }
    offerReadAloud(main, session); offerReadAloud(main, session);
    assert.equal(main.querySelectorAll('.msg-actions').length, 1, name);
    assert.equal(main.querySelectorAll('.msg-actions .read-aloud').length, 1, name);
    assert.equal(main.querySelectorAll('button').length, 1 + bars, name);
  }
  const main = page.document.createElement('div');
  offerReadAloud(main, { id: 's', messages: [...session.messages, { role: 'user', content: 'c' }] });
  assert.equal(main.children.length, 0, 'the last word is the user\'s: nothing to read');
});
