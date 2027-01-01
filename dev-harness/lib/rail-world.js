'use strict';
// Sixty threads in tasks and folders and as many old ones, as the agreed sample of the list on the left has them (4.0). All names are made up.
//   seed(fx)          writes them into the data folder before the server starts (beforeServe of browser-fixture.js)
//   takeOver(fx)      gives the page a clock that stands at 22:40, so that "today" and "yesterday" are the same at every hour a test runs, and lets a test say
//                     what a thread is at: change(fx, { <number>: 'wait' | 'run' | 'queue' | 'quiet' }). The rows come from the server; only these words are put in.
const fs = require('node:fs'), path = require('node:path');
const MIN = 60000, DAY = 1440;
// name, task, folder, minutes ago, what it is at, what it says, how far it has come
const NAMED = [
  ['首页改版：标题和首屏', '官网改版', 'site', 12, 'wait', '首页标题用哪一句？'], ['清理重复的扫描件', '合同归档', 'contracts', 26, 'wait', '删除「海桐实业-副本.pdf」？'],
  ['给客户甲的报价单第三版', '', 'quote-a', 41, 'wait', '铜价按哪一天的收盘价算？'], ['论文第四章翻译', '论文翻译', 'thesis', 18, 'fail'],
  ['上线检查', '官网改版', 'site', 4, 'run', 'file_read', [180, 312]], ['回款核对', '三季度销售', 'sales', 9, 'run', 'excel_read', [84, 120]], ['合同编号核对', '合同归档', 'contracts', 7, 'run', 'file_read'], ['渠道毛利', '三季度销售', 'sales', 2, 'queue'],
  ['三季度销售季报', '三季度销售', 'sales', 38], ['提成计算表', '', 'sales', 64], ['发版说明', '', 'app', 95], ['导航文案', '官网改版', 'site', 130], ['客户去重', '三季度销售', 'sales', 170], ['产品页翻译', '官网改版', 'site', 220],
  ['差旅标准问答', '', 'hr', 260], ['论文第三章翻译', '论文翻译', 'thesis', 300], ['周会纪要', '', 'notes', 330], ['库存盘点核对', '', 'stock', 1500], ['到期提醒', '合同归档', 'contracts', 1560], ['新闻栏目迁移', '官网改版', 'site', 1620],
  ['论文第二章翻译', '论文翻译', 'thesis', 1700], ['给供应商的催货邮件', '', 'notes', 1760], ['报价单第二版', '', 'quote-a', 1820], ['报价单', '', 'quote-b', 1890], ['服务器巡检脚本', '', 'ops', 1950], ['会议室预订表', '', 'hr', 3100],
  ['论文第一章翻译', '论文翻译', 'thesis', 3300], ['产品手册目录', '', 'docs', 4400], ['价目表核对', '', 'sales', 4600], ['标书附件整理', '', 'bid', 5900], ['图片压缩', '官网改版', 'site', 6100], ['培训讲稿', '', 'hr', 7300],
];
const OLDER = ['客户回访记录', '退货原因统计', '仓库标签模板', '年度预算草稿', '面试题整理', '车辆保险续保', '展会物料清单', '供应商评分表', '旧系统数据导出', '邮件签名统一', '门店照片重命名', '税率对照表', '质检报告汇总', '物流费用比价', '员工手册修订', '活动海报文案', '工资条模板', '售后话术', '安装说明书', '访客登记表'];
const TASKS = ['官网改版', '合同归档', '论文翻译', '三季度销售'], PINNED = 14;
const idOf = n => 'sess_rail_' + String(n).padStart(3, '0'), taskId = name => 'mission_rail_' + (TASKS.indexOf(name) + 1);
// The page's own now: 22:40 today, by the clock of the computer.
const nowOfPage = () => new Date().setHours(22, 40, 0, 0);

function seed(fx, { old = 60, folders = true } = {}) {
  const dir = path.join(fx.home, 'sessions'), missions = path.join(fx.home, 'missions'), now = nowOfPage();
  for (const one of [dir, missions]) fs.mkdirSync(one, { recursive: true });
  const all = [...NAMED, ...Array.from({ length: old }, (_, n) => [OLDER[n % OLDER.length] + (n < OLDER.length ? '' : ' ' + (1 + Math.floor(n / OLDER.length))), '', ['notes', 'hr', 'docs'][n % 3], 9 * DAY + n * 500])];
  all.forEach(([title, task, folder, ago, at], n) => {
    const id = idOf(n), stamp = new Date(now - ago * MIN).toISOString(), made = new Date(now - 40 * DAY * MIN + n * MIN).toISOString(), cwd = path.join(fx.work, folders ? folder : ''), failed = at === 'fail';
    fs.mkdirSync(cwd, { recursive: true });
    const rows = [{ role: 'user', content: title }, { role: 'assistant', content: '好了。' }];
    fs.writeFileSync(path.join(dir, id + '.json'), JSON.stringify({ id, title, titleSource: 'user', cwd, createdAt: made, updatedAt: stamp, storageVersion: 2, messageCount: 2, turnSeq: 2, seenTurnSeq: failed ? 1 : 2, messages: [], providerHistory: [], providerHistoryCount: 0,
      ...(task ? { missionId: taskId(task) } : {}), ...(n === PINNED ? { pinned: true } : {}), ...(failed ? { stewardLastTurn: { seq: 2, ok: false, aborted: false, errorClass: 'provider_no_credit' } } : {}) }, null, 2));
    fs.writeFileSync(path.join(dir, id + '.messages.ndjson'), rows.map(row => JSON.stringify({ ...row, createdAt: stamp, turnSeq: 2 })).join('\n') + '\n');
    fs.writeFileSync(path.join(dir, id + '.provider.ndjson'), ''); fs.utimesSync(path.join(dir, id + '.json'), new Date(Math.min(Date.now(), Date.parse(stamp))), new Date(Math.min(Date.now(), Date.parse(stamp))));
  });
  for (const task of TASKS) fs.writeFileSync(path.join(missions, taskId(task) + '.json'), JSON.stringify({ schema: 1, missionId: taskId(task), title: task, goal: '', acceptance: [], sessionIds: all.flatMap((one, n) => (one[1] === task ? [idOf(n)] : [])), createdAt: new Date(now - 41 * DAY * MIN).toISOString(), updatedAt: new Date(now).toISOString() }, null, 2));
  return all.length;
}

const words = { wait: n => ({ pending: { permissions: 0, questions: 1, plans: 0, pool: 0 }, asksYou: { kind: 'question', text: NAMED[n]?.[5] || '要哪一个？', interventionId: 'q' + n } }), run: n => ({ activeTurn: true, asksYou: null, pending: { permissions: 0, questions: 0, plans: 0, pool: 0 }, liveTail: { tool: NAMED[n]?.[5] || 'file_read' }, steps: NAMED[n]?.[6] || null }),
  queue: () => ({ activeTurn: false, queued: true, wait: { reason: 'capacity', label: '等空位', ahead: 1 } }), quiet: () => null };
const wordsOf = (n, at) => { const say = words[at](n); return say && { ...say, since: new Date(nowOfPage() - (NAMED[n]?.[3] || 5) * MIN).toISOString() }; };
async function takeOver(fx) {
  const now = nowOfPage() - Date.now(), says = Object.fromEntries(NAMED.flatMap((one, n) => (['wait', 'run', 'queue'].includes(one[4]) ? [[idOf(n), wordsOf(n, one[4])]] : [])));
  const source = `(() => {
    if (window.__rail) return; const Real = Date, shift = ${now};
    window.Date = class Date extends Real { constructor(...all) { if (all.length) super(...all); else super(Real.now() + shift); } static now() { return Real.now() + shift; } };
    const rail = window.__rail = { says: ${JSON.stringify(says)} }, real = window.fetch;
    window.fetch = async (input, init) => {
      const url = String(input?.url || input), got = await real(input, init);
      if (!/\\/api\\/missions(\\?|$)/.test(url) || (init?.method && init.method !== 'GET') || got.status !== 200) return got;
      const body = await got.json();
      body.missions = (body.missions || []).map(row => { const say = rail.says[row.sessionId]; if (!say) return row; const { steps, ...more } = say; return { ...row, ...more, mission: steps ? { ...row.mission, done: steps[0], milestonesTotal: steps[1] } : row.mission }; });
      return new Response(JSON.stringify(body), { status: 200, headers: got.headers });
    };
  })()`;
  await fx.cdp.send('Page.addScriptToEvaluateOnNewDocument', { source });
  await fx.reload();
}
// Another word for some threads, and the page reads its rows again (an old thread is put away or taken back: MARKER).
const MARKER = idOf(NAMED.length + 55);
let turn = false;
async function change(fx, says) {
  const now = Object.fromEntries(Object.entries(says).map(([n, at]) => [idOf(Number(n)), typeof at === 'string' ? wordsOf(Number(n), at) : at]));
  await fx.evaluate(`(() => { Object.assign(window.__rail.says, ${JSON.stringify(now)}); return true; })()`);
  turn = !turn; await fx.request('POST', '/api/session/archive', { sessionIds: [MARKER], archived: turn });
}
module.exports = { NAMED, TASKS, PINNED, MARKER, idOf, taskId, seed, takeOver, change };
