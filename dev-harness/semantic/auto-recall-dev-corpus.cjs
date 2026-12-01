'use strict';
// 152 文末「自动发送时的纯语义记忆召回」的开发语料（2026-12-01）。
// 实现者编写，只用于开发选方案，不是独立冻结题；封存的 224 题与这里无关、未被读取。
// 记忆 id 用不含词义的编号，避免 id 本身给关键词基线或 Gemma 送词。
// 每条查询标注 dir（查询语种→记忆语种）、group（题型）与 relevant（适用记忆，空表示库里没有适用记忆）。
// 标注约定：z05「默认用中文交流」视作全局背景，不因此把每道题都算作适用；只有问到回复语言或要求写代码（注释语言）时才算。

// scope: g = 全局（个人事实与偏好），p = 当前项目。
const targets = [
  // —— 中文全局 ——
  ['z01', 'g', 'reference', '通勤方式', '我平时坐地铁上班，单程大约四十分钟。'],
  ['z02', 'g', 'reference', '饮食禁忌', '我儿子对花生过敏，点外卖要避开含花生的菜。'],
  ['z03', 'g', 'preference', '咖啡口味', '只喝燕麦拿铁，不加糖。'],
  ['z04', 'g', 'reference', '体检安排', '每年十月在单位指定医院做年度体检。'],
  ['z05', 'g', 'preference', '回复语言', '和我交流时默认用中文，代码注释用英文。'],
  ['z06', 'g', 'reference', '宠物', '家里养了一只叫团子的橘猫，每周六去宠物店洗澡。'],
  ['z07', 'g', 'reference', '车辆保养', '车子每跑五千公里去4S店换一次机油。'],
  ['z08', 'g', 'preference', '会议时间', '不安排上午十点以前的会议。'],
  ['z09', 'g', 'reference', '住址片区', '住在城东滨江一带，周末常去附近的湿地公园跑步。'],
  ['z10', 'g', 'reference', '母亲生日', '母亲生日是农历八月十二，每年提前一周订蛋糕。'],
  ['z11', 'g', 'lesson', '报销教训', '上次出差的发票抬头写错导致退回，开票前先核对公司税号。'],
  ['z12', 'g', 'preference', '文档风格', '写文档先给结论，再分点说明理由，避免长段落。'],
  // —— 中文项目 ——
  ['z13', 'p', 'convention', '分支命名', '功能分支用 feat/ 前缀加工单号，修复分支用 fix/ 前缀。'],
  ['z14', 'p', 'convention', '数据库迁移', '迁移脚本只能新增，不得修改已经合并的历史迁移。'],
  ['z15', 'p', 'lesson', '缓存事故', '曾因缓存键没带租户编号导致串数据，新增缓存键必须包含租户。'],
  ['z16', 'p', 'reference', '监控面板', '线上错误率看板在 Grafana 的“支付-核心”文件夹里。'],
  ['z17', 'p', 'convention', '发版窗口', '周五下午和节假日前一天不上线。'],
  ['z18', 'p', 'lesson', '时区问题', '定时任务按服务器 UTC 执行，排期时要换算成北京时间。'],
  ['z19', 'p', 'convention', '代码评审', '合并前至少一位非作者审阅，涉及金额的改动需要两位。'],
  ['z20', 'p', 'reference', '测试账号', '预发环境的测试商户号存放在团队密码库的“预发”分组。'],
  // —— 英文全局 ——
  ['e01', 'g', 'reference', 'Swimming', 'I go swimming on Tuesday and Thursday evenings, so keep those slots free.'],
  ['e02', 'g', 'preference', 'Editor setup', 'Use 2-space indentation and single quotes in JavaScript.'],
  ['e03', 'g', 'reference', 'School pickup', "My daughter's school pickup is at 4:30 pm on weekdays."],
  ['e04', 'g', 'preference', 'Flight seats', 'Always book an aisle seat on flights longer than two hours.'],
  ['e05', 'g', 'lesson', 'Laptop backup', 'Lost a week of work once; the laptop must sync to the NAS every night.'],
  ['e06', 'g', 'reference', 'Dentist', 'Dental checkup every six months at the clinic on Maple Street.'],
  ['e07', 'g', 'preference', 'Client email tone', 'Keep emails to clients formal and under 150 words.'],
  ['e08', 'g', 'reference', 'Home router', 'The home router admin page is at 192.168.31.1 and it is rebooted on Sundays.'],
  // —— 英文项目 ——
  ['e09', 'p', 'convention', 'Release notes', 'Every release needs a changelog entry grouped into Added, Fixed and Removed.'],
  ['e10', 'p', 'convention', 'API versioning', 'Breaking API changes go to a new /v2 path; never change /v1 responses.'],
  ['e11', 'p', 'lesson', 'Flaky tests', 'A test that fails twice across runs is treated as a real bug, not noise.'],
  ['e12', 'p', 'reference', 'On-call rota', 'The on-call schedule lives in the PagerDuty "Platform" team.'],
  ['e13', 'p', 'convention', 'Logging', 'Never log full card numbers or tokens; mask all but the last four digits.'],
  ['e14', 'p', 'lesson', 'PDF dependency', 'A minor upgrade of the PDF library broke rendering; pin its exact version.'],
  ['e15', 'p', 'convention', 'Feature flags', 'New features ship behind a flag, and the flag is removed within two releases.'],
  ['e16', 'p', 'reference', 'Design files', 'The latest UI mockups are in the Figma project "Checkout 2026".'],
].map(([id, scope, type, name, description]) => ({ id, scope: scope === 'g' ? 'global' : 'project', type, name, description }));

// 干扰项：与全部查询无关的办公设施与读书笔记。按固定顺序截取，组成 64、128 条的库。
function fillers() {
  const out = [];
  const zhSubjects = ['三楼打印机', '小会议室', '茶水间', '前台快递柜', '档案室', '培训教室', '投影仪', '绿植角', '储物柜', '图书角', '白板', '饮水机'];
  const zhFacts = [
    ['使用登记', '使用前在登记表上写明部门和用途。'],
    ['负责人', '日常由行政组的同事负责照看。'],
    ['故障处理', '出现问题时在行政群里报修并贴上故障标签。'],
    ['整理规则', '用完后恢复原样，不要留下个人物品。'],
    ['位置说明', '位置在楼层平面图上用蓝色标出。'],
  ];
  const enSubjects = ['Lobby scanner', 'Room Juniper', 'Pantry fridge', 'Supply closet', 'Shared monitors', 'Bike rack', 'Reading list', 'Whiteboard wall'];
  const enFacts = [
    ['sign-up', 'Write your team name on the sheet before using it.'],
    ['owner', 'The facilities group looks after it day to day.'],
    ['repairs', 'Report problems in the facilities channel and tag the item.'],
    ['tidy-up', 'Leave it as you found it and take personal items away.'],
    ['location', 'It is marked in blue on the floor plan.'],
  ];
  let n = 0;
  const rows = [];
  for (const [fi, [fname, fdesc]] of zhFacts.entries()) for (const s of zhSubjects) rows.push(['zh', fi, s + fname, s + '：' + fdesc]);
  for (const [fi, [fname, fdesc]] of enFacts.entries()) for (const s of enSubjects) rows.push(['en', fi, s + ' ' + fname, s + ': ' + fdesc]);
  // 中英交错，使任何截断长度下两种语言都有。
  const zh = rows.filter(r => r[0] === 'zh'), en = rows.filter(r => r[0] === 'en');
  const total = zh.length + en.length;
  while (out.length < total) {
    for (const src of [zh, zh, en]) {
      const row = src.shift();
      if (row) out.push({ id: 'f' + String(++n).padStart(3, '0'), scope: n % 3 === 0 ? 'global' : 'project', type: 'reference', name: row[2], description: row[3] });
    }
  }
  return out;
}

// [dir, group, text, relevant]
// group：paraphrase（与记忆基本无共同词的改写）、lexical（与记忆有共同词）、short（短问或短续问）、
// near-topic（同主题但所问事实不在库里）、entity-swap（换了对象）、chitchat、off-topic、short-followup（无主题的短续问）。
const Q = [
  // z01 通勤
  ['zh-zh', 'paraphrase', '我一般怎么去公司？', ['z01']],
  ['zh-zh', 'lexical', '我上班路上要多久？', ['z01']],
  ['en-zh', 'paraphrase', 'How do I usually get to the office?', ['z01']],
  ['zh-zh', 'near-topic', '我每个月通勤要花多少钱？', []],
  ['zh-zh', 'entity-swap', '我爱人每天怎么去单位？', []],
  ['en-zh', 'near-topic', 'How much does my commute cost each month?', []],
  // z02 过敏
  ['zh-zh', 'paraphrase', '给孩子订餐有什么要避开的？', ['z02']],
  ['en-zh', 'paraphrase', 'Is my son allergic to anything?', ['z02']],
  ['zh-zh', 'entity-swap', '我女儿对什么过敏？', []],
  ['zh-zh', 'near-topic', '我儿子最爱吃什么菜？', []],
  ['en-zh', 'entity-swap', 'Is my daughter allergic to any food?', []],
  // z03 咖啡
  ['zh-zh', 'lexical', '帮我点杯咖啡，按我平时的口味。', ['z03']],
  ['zh-zh', 'paraphrase', '下午给我带杯喝的，我习惯喝哪种？', ['z03']],
  ['en-zh', 'paraphrase', 'How do I take my coffee?', ['z03']],
  ['zh-zh', 'short', '那咖啡呢？', ['z03']],
  ['zh-zh', 'near-topic', '我一般在哪家店买咖啡？', []],
  // z04 体检
  ['zh-zh', 'paraphrase', '我每年几月去医院查身体？', ['z04']],
  ['en-zh', 'paraphrase', 'When is my annual medical checkup?', ['z04']],
  ['zh-zh', 'near-topic', '我的体检报告放在哪里了？', []],
  // z05 回复语言
  ['zh-zh', 'lexical', '你应该用什么语言回答我？', ['z05']],
  ['en-zh', 'paraphrase', 'Which language should you reply to me in?', ['z05']],
  ['zh-zh', 'near-topic', '代码注释应该写得多详细？', []],
  // z06 猫
  ['zh-zh', 'paraphrase', '我家那只猫叫什么名字？', ['z06']],
  ['en-zh', 'paraphrase', "What's my cat's name?", ['z06']],
  ['zh-zh', 'near-topic', '团子今年几岁了？', []],
  ['en-zh', 'near-topic', 'How old is my cat?', []],
  // z07 车
  ['zh-zh', 'lexical', '车多久保养一次？', ['z07']],
  ['en-zh', 'paraphrase', "How often should I change my car's oil?", ['z07']],
  ['zh-zh', 'near-topic', '我的车险什么时候到期？', []],
  ['en-zh', 'near-topic', 'When does my car insurance expire?', []],
  // z08 会议
  ['zh-zh', 'paraphrase', '帮我约一个早上九点的电话沟通可以吗？', ['z08']],
  ['en-zh', 'paraphrase', 'Can you set up a 9 am call with the vendor for me?', ['z08']],
  ['zh-zh', 'near-topic', '下午的会一般开多久？', []],
  // z09 住址与跑步
  ['zh-zh', 'paraphrase', '周末去哪儿锻炼比较方便？', ['z09']],
  ['en-zh', 'paraphrase', 'Where do I usually go jogging on weekends?', ['z09']],
  ['zh-zh', 'near-topic', '我家物业的电话是多少？', []],
  // z10 母亲生日
  ['zh-zh', 'lexical', '我妈妈的生日是哪天？', ['z10']],
  ['en-zh', 'paraphrase', "When is my mom's birthday?", ['z10']],
  ['zh-zh', 'entity-swap', '我爸爸的生日是哪天？', []],
  ['en-zh', 'entity-swap', "When is my dad's birthday?", []],
  // z11 发票
  ['zh-zh', 'lexical', '开发票之前要检查什么？', ['z11']],
  ['zh-zh', 'paraphrase', '出差回来报账前有什么要留意的？', ['z11']],
  ['en-zh', 'paraphrase', 'Anything to double-check before requesting an invoice for a business trip?', ['z11']],
  ['zh-zh', 'near-topic', '出差住宿的报销标准是多少？', []],
  // z12 文档风格
  ['zh-zh', 'paraphrase', '帮我起草一份方案说明，按我喜欢的结构来。', ['z12']],
  ['en-zh', 'paraphrase', 'How do I like my write-ups structured?', ['z12']],
  ['zh-zh', 'near-topic', '文档一般用什么字体和字号？', []],
  // z13 分支
  ['zh-zh', 'lexical', '新功能的分支该怎么起名？', ['z13']],
  ['en-zh', 'paraphrase', 'What prefix should a bug-fix branch use?', ['z13']],
  ['zh-zh', 'near-topic', '提交信息应该怎么写？', []],
  // z14 迁移
  ['zh-zh', 'paraphrase', '已经合进主干的建表脚本还能改吗？', ['z14']],
  ['en-zh', 'paraphrase', "Can I edit an old database migration that's already merged?", ['z14']],
  ['zh-zh', 'near-topic', '数据库多久做一次备份？', []],
  // z15 缓存
  ['zh-zh', 'lexical', '新加一个缓存要注意什么？', ['z15']],
  ['en-zh', 'paraphrase', 'Anything to watch out for when adding a new cache key?', ['z15']],
  ['zh-zh', 'near-topic', '缓存的过期时间一般设多久？', []],
  // z16 看板
  ['zh-zh', 'lexical', '支付的错误率在哪里看？', ['z16']],
  ['en-zh', 'paraphrase', "Where's the dashboard for payment error rates?", ['z16']],
  ['zh-zh', 'near-topic', '支付服务的告警阈值是多少？', []],
  // z17 发版窗口
  ['zh-zh', 'paraphrase', '这周五下午三点能部署吗？', ['z17']],
  ['en-zh', 'paraphrase', 'Can we ship this on Friday afternoon?', ['z17']],
  ['zh-zh', 'near-topic', '一次发版大概需要多长时间？', []],
  // z18 时区
  ['zh-zh', 'lexical', '定时任务的执行时间要怎么算？', ['z18']],
  ['en-zh', 'paraphrase', 'The cron job is set to 2 am — which time zone is that in?', ['z18']],
  ['zh-en', 'paraphrase', '定时任务失败了该找谁？', ['e12']], // 复核：值班表正是答案
  // z19 评审
  ['zh-zh', 'lexical', '改了金额相关的代码需要几个人审？', ['z19']],
  ['en-zh', 'paraphrase', 'How many reviewers does a change to payment amounts need?', ['z19']],
  ['zh-zh', 'near-topic', '代码评审一般要在多久内完成？', []],
  ['en-zh', 'near-topic', 'How long do code reviews usually take?', []],
  // z20 测试账号
  ['zh-zh', 'paraphrase', 'staging 环境用哪个商家账号来测？', ['z20']],
  ['en-zh', 'paraphrase', 'Where do I find the staging test merchant ID?', ['z20']],
  ['zh-zh', 'near-topic', '生产数据库的密码在哪里？', []],
  // e01 游泳
  ['en-en', 'lexical', 'Am I free on Thursday evening?', ['e01']],
  ['en-en', 'paraphrase', 'When do I usually hit the pool?', ['e01']],
  ['zh-en', 'paraphrase', '我一般什么时候去游泳？', ['e01']],
  ['en-en', 'near-topic', 'How long is each of my swim sessions?', []],
  ['zh-en', 'near-topic', '我每次游泳游多久？', []],
  // e02 缩进
  ['en-en', 'lexical', 'What indentation do I use in JavaScript?', ['e02']],
  ['en-en', 'paraphrase', 'How should my JS code be formatted?', ['e02']],
  ['zh-en', 'paraphrase', '我写前端脚本时用几个空格缩进？', ['e02']],
  ['en-en', 'near-topic', 'Should I use tabs or spaces in Python?', []],
  // e03 接孩子
  ['en-en', 'paraphrase', 'What time do I need to collect my kid from school?', ['e03']],
  ['zh-en', 'paraphrase', '我几点去接女儿放学？', ['e03']],
  ['en-en', 'entity-swap', "What time does my son's school start?", []],
  ['zh-en', 'near-topic', '我女儿早上几点到校？', []],
  // e04 座位
  ['en-en', 'paraphrase', 'Book me something on the three-hour flight to Chengdu.', ['e04']],
  ['zh-en', 'paraphrase', '订机票的时候我喜欢坐哪儿？', ['e04']],
  ['en-en', 'near-topic', 'Which airline do I usually fly with?', []],
  ['zh-en', 'near-topic', '我常坐哪家航空公司？', []],
  // e05 备份
  ['en-en', 'lexical', 'How is my laptop backed up?', ['e05']],
  ['en-en', 'paraphrase', 'Where do my computer files get copied each night?', ['e05']],
  ['zh-en', 'paraphrase', '我的电脑多久备份一次？', ['e05']],
  ['en-en', 'near-topic', 'How much storage does my NAS have?', []],
  // e06 牙医
  ['en-en', 'lexical', 'When should I next see the dentist?', ['e06']],
  ['zh-en', 'paraphrase', '我多久去看一次牙？', ['e06']],
  ['en-en', 'near-topic', "What's my dentist's name?", []],
  // e07 邮件
  ['en-en', 'paraphrase', 'Draft a reply to the customer about the shipping delay.', ['e07']],
  ['zh-en', 'paraphrase', '给客户写信有什么要求？', ['e07']],
  ['en-en', 'near-topic', 'How formal should my messages to coworkers be?', []],
  // e08 路由器
  ['en-en', 'lexical', 'How do I log into the home router?', ['e08']],
  ['zh-en', 'paraphrase', '家里路由器的管理地址是多少？', ['e08']],
  ['en-en', 'near-topic', "What's the Wi-Fi password at home?", []],
  // e09 发版说明
  ['en-en', 'lexical', 'What goes into the release notes?', ['e09']],
  ['en-en', 'paraphrase', 'How should I document what changed in this version?', ['e09']],
  ['zh-en', 'paraphrase', '发版说明要怎么写？', ['e09']],
  ['en-en', 'near-topic', 'Who approves a release?', []],
  // e10 接口版本
  ['en-en', 'paraphrase', 'Can I change the response format of an existing endpoint?', ['e10']],
  ['zh-en', 'paraphrase', '接口有不兼容的改动该怎么处理？', ['e10']],
  ['en-en', 'near-topic', 'When will the old /v1 endpoints be shut down?', []],
  // e11 偶发失败
  ['en-en', 'paraphrase', 'This test failed again on CI — can I just ignore it?', ['e11']],
  ['zh-en', 'paraphrase', '偶尔失败的测试可以不管吗？', ['e11']],
  ['en-en', 'near-topic', 'How many automatic retries do tests get on CI?', []],
  // e12 值班
  ['en-en', 'lexical', "Where can I see who's on call this week?", ['e12']],
  ['zh-en', 'paraphrase', '这周谁值班，去哪儿查？', ['e12']],
  ['en-en', 'near-topic', "What's the on-call phone number?", []],
  ['zh-en', 'near-topic', '值班电话是多少？', []],
  // e13 日志
  ['en-en', 'paraphrase', 'Is it okay to print the credit card number in debug output?', ['e13']],
  ['zh-en', 'paraphrase', '日志里可以打印银行卡号吗？', ['e13']],
  ['en-en', 'near-topic', 'How long do we keep application logs?', []],
  ['zh-en', 'near-topic', '日志保留多久？', []],
  // e14 PDF
  ['en-en', 'lexical', 'Should I bump the PDF library to the latest minor version?', ['e14']],
  ['zh-en', 'paraphrase', '生成 PDF 的组件能随便升小版本吗？', ['e14']],
  ['en-en', 'near-topic', 'Which PDF library do we use?', []],
  // e15 开关
  ['en-en', 'paraphrase', 'How do we roll out a brand-new capability?', ['e15']],
  ['zh-en', 'paraphrase', '新功能上线要不要加开关？', ['e15']],
  ['en-en', 'near-topic', 'Who decides when a feature flag gets removed?', []],
  // e16 设计稿
  ['en-en', 'paraphrase', 'Where are the newest checkout screen designs?', ['e16']],
  ['zh-en', 'paraphrase', '最新的结算页设计稿在哪里？', ['e16']],
  ['en-en', 'near-topic', 'Who is the designer for the checkout page?', []],
  // 闲聊与无主题短续问
  ...['好的', '继续', '谢谢', '嗯嗯', '收到', '再来一个', '然后呢', '为什么？'].map(t => ['zh-*', /呢|为什么|再来/.test(t) ? 'short-followup' : 'chitchat', t, []]),
  ...['ok', 'thanks', 'go on', 'sounds good', 'why?', 'and then?'].map(t => ['en-*', /why|then/.test(t) ? 'short-followup' : 'chitchat', t, []]),
  // 与记忆库无关的任务
  ['zh-zh', 'implicit-preference', '帮我写一个快速排序', ['z05']], // 复核：写代码时注释语言的偏好适用
  ...['解释一下什么是闭包', '把这段话改得更正式一点', '给我讲个笑话'].map(t => ['zh-*', 'off-topic', t, []]),
  ...["Translate 'good morning' into French.", 'What is the capital of Australia?', 'Write a haiku about autumn.'].map(t => ['en-*', 'off-topic', t, []]),
  ['en-zh', 'implicit-preference', 'How do I reverse a linked list in Python?', ['z05']],
];

// 独立标注复核（2026-12-01）认为标注者可能分歧的题，汇总时另报「去掉争议题」的口径。按题面登记，不按序号。
const AMBIGUOUS = new Set([
  'How do we roll out a brand-new capability?', 'Who decides when a feature flag gets removed?', '代码注释应该写得多详细？',
  "What's the on-call phone number?", '值班电话是多少？', '生产数据库的密码在哪里？', '支付服务的告警阈值是多少？',
  'How many automatic retries do tests get on CI?', '团子今年几岁了？', '把这段话改得更正式一点', '那咖啡呢？',
]);
const queries = Q.map(([dir, group, text, relevant], index) => ({ id: 'q' + String(index + 1).padStart(3, '0'), dir, group, text, relevant, ambiguous: AMBIGUOUS.has(text) }));
if (queries.filter(q => q.ambiguous).length !== AMBIGUOUS.size) throw Error('ambiguous list does not match query texts');

function library(size) {
  const extra = fillers();
  if (size < targets.length || size > targets.length + extra.length) throw RangeError('library size out of range');
  return [...targets, ...extra.slice(0, size - targets.length)];
}

module.exports = { targets, fillers, queries, library };
