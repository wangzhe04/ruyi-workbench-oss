'use strict';
/* The example: the same tasks, talks and files on every page. Nothing here is structure or look. */
const PIC = {
  air: '<svg viewBox="0 0 160 80" preserveAspectRatio="xMidYMid slice"><path d="M0 0h160v80H0z" fill="#c9d2dc"/><path d="M0 58 160 34v46H0z" fill="#aebac7"/><path d="m22 46 26-8 26 6-26 9zM80 40l28-8 28 6-28 10z" fill="#75869a"/><path d="M22 46v9l26 8V53zM80 40v11l28 9V48z" fill="#5d6e82"/><path d="M48 53v10l26-9v-10zM108 48v12l28-10V38z" fill="#8c9bad"/></svg>',
  people: '<svg viewBox="0 0 160 80" preserveAspectRatio="xMidYMid slice"><path d="M0 0h160v80H0z" fill="#e4ddd2"/><g fill="#a08c78"><circle cx="48" cy="34" r="10"/><path d="M28 80c0-22 8-32 20-32s20 10 20 32z"/><circle cx="112" cy="34" r="10"/><path d="M92 80c0-22 8-32 20-32s20 10 20 32z"/></g><g fill="#6e5c4c"><circle cx="80" cy="28" r="12"/><path d="M56 80c0-26 10-36 24-36s24 10 24 36z"/></g></svg>',
  plain: '<svg viewBox="0 0 160 80" preserveAspectRatio="xMidYMid slice"><path d="M0 0h160v80H0z" fill="#2b4a6b"/><path d="M18 30h78v8H18z" fill="#fff"/><path d="M18 46h50v4H18z" fill="#a9bdd2"/></svg>'
};
const TABLE = (r => `<table><tr><th>区域<th>上季（万元）<th>本季（万元）<th>环比</tr>${r.map(x => `<tr><td>${x[0]}<td>${x[1]}<td>${x[2]}<td>${x[4] ? `<b>${x[3]}</b>` : x[3]}</tr>`).join('')}</table>`)([['上海', 412, 455, '+10.4%'], ['苏州', 331, 349, '+5.4%'], ['宁波', 188, 196, '+4.3%'], ['杭州', 298, 301, '+1.0%'], ['南京', 256, 214, '−16.4%', 1], ['合肥', 142, 118, '−16.9%', 1]]);
const PAPER = {
  '华东区Q3周报.docx': `<h1>华东区 Q3 销售周报</h1><p>整体比上季多 0.4%，南京、合肥两区下滑。</p><h3>数字</h3>${TABLE.replace(/（万元）/g, '')}<h3>原因</h3><p>南京两家老客户没有续单，占了少掉的一大半。合肥新客户从 14 家降到 5 家。</p><h3>下周要盯的事</h3><p>南京：两家老客户的续约，周三前回话。</p><p>合肥：补一名区域经理。</p>`,
  '汇总.xlsx': `<h3>汇总 · 120 行</h3>${TABLE.replace(/（万元）/g, '')}<p class="quiet">9 月有 3 行金额是空的，已经标黄。</p>`,
  '首页.html': '<h3>改了 2 处</h3><p>专注工业泵阀，<del>十五年经验</del><ins>二十年经验</ins>，服务 300 多家工厂。</p><p>从第一台泵到今天，<del>十五年</del><ins>二十年</ins>，只做一件事。</p>',
  '联系我们.html': '<h3>改了 1 处</h3><p><del>十五年</del><ins>二十年</ins>老厂，欢迎来厂里看看。</p>',
  '产品页_英文.docx': '<h1>Industrial Pumps</h1><p>Five product pages, translated from Chinese.</p><h3>Centrifugal pumps</h3><p>Built for continuous duty in chemical and water plants.</p><h3>Valves</h3><p>From DN15 to DN600, tested one by one.</p>',
  '放假通知摘要.docx': '<h1>元旦放假通知，摘要</h1><p>1 月 1 日到 3 日放假，4 日上班。</p><h3>要做的事</h3><p>值班表 12 月 28 日前交行政。离开前关电、关窗。</p>'
};
const SCANS = ['合同_2021-03_宏达.pdf', '合同_2021-04_远洋（补充）.pdf', '验收单_2021-06.pdf', '合同_2021-07_立新.pdf', '合同_2021-11_海通.pdf', '验收单_2022-01.pdf'];
const Q_HOME = { kind: 'q', q: '首页用哪一版大图？', opts: [['air', '工厂航拍', '气派，但手机上看不清'], ['people', '客户合影', '亲切，要先拿到 3 位客户的授权'], ['plain', '纯色加标题', '最快，今天就能上线']] };
const P_SCANS = { kind: 'p', q: '要删掉「扫描件」里的 23 个文件', short: '要删 23 个文件，删了找不回来', no: '不删', yes: '删掉这 23 个', names: SCANS, all: 23, note: '都是两年没动过的，一共 412 MB。', cmd: 'Get-ChildItem .\\扫描件 -Recurse | Where-Object LastWriteTime -lt (Get-Date).AddYears(-2) | Remove-Item -Force' };
const P_UNKNOWN = { kind: 'p', q: '我说不准这条命令会动到哪些文件', short: '要跑一条命令，说不准会动到什么', no: '不跑', yes: '照样跑', unknown: true, cmd: 'python 整理.py --src .\\扫描件 --apply' };

function WORLD(kind) {
  const f = (n, m, o) => ({ n, m, ...o });
  const T = {
    datu: { n: '首页大图定稿', dir: '官网改版', st: 'wait', at: '刚刚', waited: '12 分钟', ask: Q_HOME, talk: [{ u: '首页大图切三版给我看看，定了就放上去' }, { steps: 5, a: '<p>三版都切好了，手机和电脑的尺寸都有。选一版，我就放上去。</p>' }], after: '大图放上去了，手机和电脑都看过。' },
    wenan: { n: '旧文案替换', dir: '官网改版', st: 'run', at: '刚刚', now: '在改第 3 页，共 8 页', talk: [{ u: '网站上还写着“十五年经验”的地方，都改成“二十年”，语气别变' }, { steps: 4, a: '<p>一共找到 8 页、21 处。大部分直接换数字就行，「关于我们」那一页整句要重写，我改完放在最后给你对照。</p>' }], files: [f('首页.html', '改了 2 处', { ch: 1 }), f('联系我们.html', '改了 1 处', { ch: 1 })], after: '8 页都改好了，一共 21 处。' },
    jiancha: { n: '上线前检查', dir: '官网改版', st: 'run', at: '刚刚', now: '在查链接，请了一个帮手', helpers: 1, talk: [{ u: '上线前把全站的链接和图片都查一遍' }, { steps: 9, a: '<p>图片都在，没有缺的。链接有 312 个，请了一个帮手分头查。</p>' }], after: '查完了，312 个链接里有 2 个打不开。' },
    fanyi: { n: '产品页翻译', dir: '官网改版', st: 'done', at: '10:52', one: '做完了，5 页英文都好了', talk: [{ u: '产品页翻成英文，术语照公司的词表' }, { steps: 7, a: '<p>5 页都翻好了，术语照词表，有两个词表里没有的我标了出来。</p>', files: [f('产品页_英文.docx', '5 页，新做的')] }] },
    lianxi: { n: '联系我们页面', dir: '官网改版', st: '', at: '前天', talk: [{ u: '联系我们页面加上新地址' }, { steps: 2, a: '<p>加好了，地图也换成了新厂的位置。</p>' }] },
    saomiao: { n: '清掉两年前的旧扫描件', dir: '合同归档', st: 'wait', at: '刚刚', waited: '4 分钟', ask: P_SCANS, talk: [{ u: '扫描件太多了，两年以前的都清掉' }, { steps: 3, a: '<p>找到了，最早的是 2021 年 3 月的。删之前请你看一眼名单。</p>' }], after: '23 个都删了，腾出 412 MB。' },
    gaiming: { n: '扫描件改名', dir: '合同归档', st: '', at: '08:30', talk: [{ u: '扫描件按日期改名' }, { steps: 6, a: '<p>412 个文件都带上了日期。</p>' }] },
    quezhang: { n: '找出缺章的合同', dir: '合同归档', st: '', at: '昨天', talk: [{ u: '哪些合同没盖章？' }, { steps: 8, a: '<p>一共 6 份，列在「缺章合同.xlsx」里。</p>' }] },
    zhoubao: { n: '三张销售表合成周报', dir: '销售周报', st: '', at: '10:47', talk: [{ u: '把三个月的销售表合成一张，看看哪个区掉得最多，再写成两页周报' }, { steps: 6, a: `<p>三张表合好了，一共 120 行，没有重复单号。整体比上季多 0.4%。</p>${TABLE}<p><b>掉得最多的是合肥和南京。</b>南京主要少在两家老客户没有续单，合肥是新客户从 14 家降到 5 家。9 月表里有 3 行金额是空的，我按 0 算，已经标黄。</p>`, files: [f('华东区Q3周报.docx', '两页，新做的'), f('汇总.xlsx', '新做的')], cmd: 1 }] },
    kehu: { n: '客户名单去重', dir: '销售周报', st: '', at: '周二', talk: [{ u: '客户名单去重' }, { steps: 3, a: '<p>去掉 18 个重复的，留下 246 个。</p>' }] },
    youjian: { n: '给王总的邮件', dir: '销售周报', st: '', at: '周一', talk: [{ u: '给王总写封邮件，说周报晚一天' }, { steps: 1, a: '<p>写好了，三句话，在草稿里。</p>' }] }
  };
  const G = [['官网改版', ['datu', 'wenan', 'jiancha', 'fanyi', 'lianxi']], ['合同归档', ['saomiao', 'gaiming', 'quezhang']], ['三季度销售周报', ['zhoubao', 'kehu', 'youjian']]];
  let older = 14;
  if (kind === 'calm') { T.datu.st = ''; T.datu.at = '10:40'; T.saomiao.st = ''; T.saomiao.at = '10:31'; }
  if (kind === 'fail') { T.wenan = { ...T.wenan, st: 'fail', one: '没做成，DeepSeek 不认这段密钥', fail: 1 }; }
  if (kind === 'unknown') { T.saomiao.ask = P_UNKNOWN; T.saomiao.talk = [{ u: '用「整理.py」把扫描件整理一下' }, { steps: 2, a: '<p>脚本在，也能跑。它会改动哪些文件，要跑起来才知道。</p>' }]; }
  if (kind === 'many') {
    const add = (g, rows) => { const ids = rows.map(([n, at, st, x], i) => { const id = 'x' + g + i; T[id] = { n, dir: g, st: st || '', at, talk: [{ u: n }, { steps: 3, a: '<p>做好了。</p>' }], ...x }; return id; }); G.push([g, ids]); };
    const read = (q) => ({ waited: '1 分钟', ask: { kind: 'p', soft: 1, q, short: q, no: '不行', yes: '可以', note: '只是看，不会改动。', cmd: 'read_file' } });
    add('行政', [['元旦值班表', '10:20', 'wait', { waited: '31 分钟', ask: { kind: 'q', q: '1 月 2 日谁值班？', opts: [['', '陈晓', '上次是国庆值的'], ['', '李明', '他说过可以换']] } }], ['十二月报销汇总', '今天', 'wait', read('要看「报销」文件夹外面的 3 张发票')], ['会议室预定表', '周一', ''], ['差旅费说明', '周二', ''], ['放假通知', '周二', '']]);
    add('客户回访', [['给老客户的回访问题', '今天', 'wait', { waited: '40 秒', left: '还剩 28 秒', ask: { kind: 'p', soft: 1, q: '要读「客户资料」里的 3 个文件', short: '要读「客户资料」里的 3 个文件', no: '都不行', yes: '3 个都可以', note: '只是看，不会改动。', names: ['客户资料_华东.xlsx', '客户资料_华南.xlsx', '老客户联系人.docx'], each: 1 } }], ['回访记录整理', '昨天', 'fail', { one: '没做成，表格被别的程序占着' }], ['流失客户名单', '周一', ''], ['满意度小结', '上周', '']]);
    add('招聘', [['车间主管招聘启事', '昨天', ''], ['简历初筛', '昨天', 'done', { one: '做完了，37 份里挑出 6 份' }], ['面试安排', '周一', ''], ['岗位说明', '上周', ''], ['质检员笔试题', '上周', '']]);
    T.zhoubao.talk = [{ u: '三个月的销售表都在文件夹里，先看看有没有问题' }, { steps: 4, a: '<p>看过了。7 月 41 行，8 月 38 行，9 月 41 行。</p><ul><li>客户名称里有 6 处多余的空格</li><li>“宁波”在 7 月写成了“宁波市”</li><li>9 月有 3 行金额是空的</li></ul><p>要我直接改在原表里，还是另外存一份？</p>' }, { u: '另外存一份，原表别动' }, { steps: 3, a: '<p>好。原表一个字没动，改过的存成了「整理后」。</p>' }, ...T.zhoubao.talk]; older = 0;
  }
  if (kind === 'fresh') return { T: {}, G: [], older: 0 };
  return { T, G, older };
}
const SETTINGS = [
  ['AI 服务', '已接上 DeepSeek 和通义千问。平常用 DeepSeek V3，小事用 Qwen 8B。', [['DeepSeek', ['换密钥', '问它一句试试', '拿掉']], ['通义千问', ['换密钥', '问它一句试试', '拿掉']], ['再接一个', ['贴一段', '自己填']]]],
  ['问不问我', '新任务：危险的才问。我不回答，就一直等。', [['新任务', ['每步都问', '改文件不问', '危险的才问'], 2], ['我不回答', ['一直等', '2 分钟后算不行'], 0]]],
  ['管家', '开着。小事替我定，可以按规则替我点头。', [['替我点头', ['按规则可以', '都等我'], 0], ['新来的事', ['帮我盯着', '不用'], 0]]],
  ['花钱', '管家每天最多花 5 元。没填价钱的服务，这条管不住。', [['每天最多', ['2 元', '5 元', '10 元', '不限'], 1]]],
  ['提醒', '等我的时候、做完的时候叫我。晚上 10 点到早上 8 点不打扰。', [['等我的时候', ['叫我', '不用'], 0], ['做完的时候', ['叫我', '不用'], 0]]],
  ['怎么跟我说话', '先说结论，短一点。', [['长短', ['短一点', '照常', '细一点'], 0]]],
  ['文件夹', '新任务放在「如意工作区」。另外还能用 5 个。', [['新任务放在', ['如意工作区', '换一个…'], 0]]],
  ['隐私', '密钥发出去之前会藏起来。姓名、电话不藏。', [['密钥', ['藏起来', '不藏'], 0], ['姓名、电话', ['藏起来', '不藏'], 1]]],
  ['外观和语言', '跟着 Windows 走，简体中文。', [['外观', ['跟着 Windows', '浅色', '深色'], 0], ['语言', ['跟着 Windows', '简体中文', 'English'], 1]]],
  ['备份', '3 天前备份过一次。', [['备份', ['现在备份', '从备份找回…']]]],
  ['更新和检查', '已经是最新的 3.5.0，一切正常。', [['检查', ['查一遍', '找新版本']]]]
];
