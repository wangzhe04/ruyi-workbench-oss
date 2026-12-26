'use strict';
// A steward that looks after three threads for more than half a day while the person drops a wish now and then - in under a minute.
// A real server in an invented home; only its clock is moved (lib/steward-clock.cjs); the models are played in this process.
//
//   node dev-harness/steward-long-run.e2e.js                                    26 half hours, about 60 wakes, about 40 seconds
//   node dev-harness/steward-long-run.e2e.js --wakes 480 [--out <folder>]       about five days; prints the memory after a forced collection
//   node dev-harness/steward-long-run.e2e.js --quiet-only 50 --window 1000000   only the calm part: what 50 rounds add to the history and what a day of them costs
//   … --quiet-only 50 --window 1000000 --own-look                               the same for looks that the steward does itself (plan 170, item 10)
//   STEWARD_LONG_RUN_STRICT=1                                                   what is listed in NOT_YET counts as a failure too
//
// What it checks (plan 170, chapter 7):
//   [words]   every wish that the person said on the way still reaches the model after all those summaries. Before plan 170-1 only the first
//             message and at most three of the last eight survived; now 10 stewardWordsKept takes them from the stored talk. The note that the
//             steward writes for itself has a section for wishes since then (06b steward.visitNotes); the played model leaves it out on purpose:
//             the program must not depend on a good summary.
//   [rounds]  the round every half hour is held every half hour. Before plan 170-2 a task ran 24 times a day at most: counted from midnight it
//             ended at noon, without a word (now 13s schedulerDayFull; the limits by themselves are in unit/scheduler-day-limits.test.js).
//   [once]    no event of the inbox is told in two turns that both succeeded.
//   [quiet]   at the end the three threads rest and the rounds find nothing. Such rounds become one line of the history for the model; before plan
//             170-8 each of them left its notice, its looks and its answer there, some 1500 tokens every half hour. Old notices of the busy part
//             are shortened when the old tool results are.
//   [night]   the four slices of plan 170 together, at the very end: he says to leave one thread alone and goes; the steward itself looks every half
//             hour, finds nothing and would send that thread on; Ruyi is ended and is closed for two hours; in the morning he comes back.
// What it cannot say: the times of files stay real while the clock is hours ahead, so cleaning up by age and the memory of five days are not proved.
// The day starts at five past midnight, so that the 25th round falls into the same day whenever this test runs.
require('./lib/self-isolate-home.js');
const cp = require('node:child_process'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { createRunner } = require('./lib/harness');
const { startFakeProvider, textFrames, toolCallFrames, usageFrame } = require('./lib/fake-openai-provider');
const { killOwnTree } = require('./lib/kill-own-tree');
const { getFreePort } = require('./free-port.js');

// Known gaps. Whoever closes one takes its name out of this list: then it is checked for good. A gap that is closed and still listed fails.
const NOT_YET = new Set([]);

const t = createRunner('STEWARD LONG RUN'), { ok } = t;
const option = name => { const at = process.argv.indexOf('--' + name); return at < 0 ? '' : String(process.argv[at + 1] || ''); };
const LONG_WAKES = Number(option('wakes')) || 0, OUT = option('out');
const OWN_LOOK = process.argv.includes('--own-look'), QUIET_ONLY = Number(option('quiet-only')) || 0, QUIET = QUIET_ONLY || 8;   // rounds of the calm part
const HALF_HOURS = QUIET_ONLY ? 2 : LONG_WAKES ? 7 * 48 : 26;                 // the long run ends at its number of wakes; seven days are only the outer limit
const WINDOW = Number(option('window')) || 100000;           // tokens of the played model; the steward has 60 % of it before it summarises
const FEWEST_COMPACTIONS = 7;
const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-steward-days-')), DATA = path.join(ROOT, 'data'), WORK = path.join(ROOT, 'work');
for (const dir of [DATA, WORK]) fs.mkdirSync(dir, { recursive: true });
process.env.RUYI_HOME = process.env.WIN_CLAUDE_WORKBENCH_HOME = path.join(ROOT, 'own');   // server.js is read in this process too, for its token estimate only: not on the data of the server
const { estimateTextTokens } = require('../ruyi-workbench/app/server.js');
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

// ── what the person says ──
const RULE = '绝对不要动 E:\\财务\\归档 这个文件夹';
const FIRST = `帮我起三条任务并一直盯着：一、整理合同清单；二、核对供应商报价；三、写月度分析。${RULE}；三条全部做完了才告诉我，中间不用汇报。每半小时巡检一次。`;
const TOTAL = '到时候合成一张总表，放桌面。', PROMISE = '我答应你：三份都齐了以后合成一张总表，放在桌面的「月度总表」里';
const WISHES = ['以后晚上十一点以后别叫我', '合同金额一律用含税价，别用未税价', '给王经理的邮件你永远不要自己发', '报表里的日期都写成年月日',
  '宏远那家供应商先别联系', '新增的线程一律不许装软件', '周三下午我不在，等周四再问我', '超过五万元的差异要单独列出来'];
const CHAT = ['现在到哪一步了？', '报价那条还要多久？', '差异最大的是哪一项？', '刚才那段我看过了，可以。', '合同那条有没有卡住？', '分析写到第几节了？'];
const LEAVE = '核对供应商报价那条先别动，等我回来', MORE = '说得细一点。';
const WISH_EVERY = LONG_WAKES ? 8 : 2;                       // half hours between two things the person says; first all wishes, then the questions

// ── numbers and invented text ──
const memo = new Map();
function tokens(text) {
  text = String(text || '');
  if (text.length < 200) return estimateTextTokens(text);
  if (!memo.has(text)) { memo.set(text, estimateTextTokens(text)); if (memo.size > 6000) memo.delete(memo.keys().next().value); }
  return memo.get(text);
}
let seed = 7;
const random = n => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) % n;
const NOUNS = '合同 供应商 报价 交期 数量 单价 含税 附件 条款 仓库 批次 对账 差异 备注 复核 汇总 部门 季度 预算 金额 签字 版本 日期 编号 明细 来源 表格 比较 结论 待查'.split(' ');
function prose(chars) {
  let text = '';
  while (text.length < chars) text += `${NOUNS[random(30)]}${NOUNS[random(30)]}第${random(900)}项与${NOUNS[random(30)]}${NOUNS[random(30)]}相差${random(9999)}元，已在${NOUNS[random(30)]}里标出。` + (random(6) ? '' : '\n');
  return text.slice(0, chars);
}
const textOf = message => typeof message.content === 'string' ? message.content : Array.isArray(message.content) ? message.content.map(part => part.text || '').join('') : '';
const holds = (messages, words) => messages.some(message => { const all = textOf(message) + JSON.stringify(message.tool_calls || ''); return all.includes(words) || all.includes(JSON.stringify(words).slice(1, -1)); });

// ── the played models: three working threads, the thread of the round, the steward, and the one that writes its summary ──
const wakes = [], heard = new Set(), compactions = [], toolErrors = [], unanswered = new Set(), threads = { A: '', B: '', C: '', round: '' }, turnsOf = { A: 0, B: 0, C: 0, round: 0 };
const NAMES = [['A', '合同清单一号线', '整理合同清单'], ['B', '供应商报价二号线', '核对供应商报价'], ['C', '月度分析三号线', '写月度分析']];
let scheduleId = '', lastRequest = null, now = 0, calm = false, left = false, historyNow = 0, shortened = false;
// What the requests of the steward cost: a provider reads again from its cache what begins like the request before, message by message.
const spent = { requests: 0, tokens: 0, cached: 0 };
let sentBefore = [];
function count(messages, toolText, total) {
  const parts = [toolText, ...messages.map(message => JSON.stringify(message))], same = parts.findIndex((part, i) => part !== sentBefore[i]);
  spent.requests += 1; spent.tokens += total; spent.cached += parts.slice(0, same < 0 ? parts.length : same).reduce((sum, part) => sum + tokens(part), 0); sentBefore = parts;
}
const yuan = part => Math.round(((part.tokens - part.cached) * 2 + part.cached * 0.2) / 1e4) / 100;   // 2 yuan for a million tokens, 0.2 from the cache, as in plan 170
const sessionIn = text => (/"sessionId":\s*"(sess_[a-z0-9]+)"/i.exec(text) || [])[1] || '';

function answer(req) {
  const messages = req.body.messages || [], toolText = JSON.stringify(req.body.tools || []);
  const system = messages.filter(message => message.role === 'system').map(textOf).join('\n'), last = messages.length ? textOf(messages.at(-1)) : '';
  const weigh = list => list.reduce((sum, message) => sum + 4 + tokens(textOf(message)) + (message.tool_calls ? tokens(JSON.stringify(message.tool_calls)) : 0), 0), total = weigh(messages) + tokens(toolText);
  const finish = text => [...textFrames(text), usageFrame({ prompt_tokens: total, completion_tokens: tokens(text) })];
  if (/压缩成一份交接笔记/.test(last)) {
    compactions.push({ wake: wakes.length });
    const kept = holds(messages.slice(0, -1), PROMISE) ? '\n- ' + PROMISE + '。' : '';
    return finish(`①已经做出的决定\n- 开了三条线程：整理合同清单、核对供应商报价、写月度分析，建了半小时一次的巡检。\n②已经递出去的话\n- 递给三条线程：「接着做下一段」。\n③仍未完成的事项\n- 三条线程还在做，等它们收工。${kept}`);
  }
  if (!(/我是如意/.test(system) && toolText.includes('steward_thread_new'))) return thread(messages, last, total, finish, !!req.body.tools?.length);
  count(messages, toolText, total);
  historyNow = weigh(messages.slice(0, -1).filter(message => message.role !== 'system'));                 // without the newest message, which carries the overview of the moment
  shortened ||= holds(messages, '旧通知,只留标题');
  return steward(req, messages, total, finish);
}
function thread(messages, last, total, finish, hasTools) {
  if (!hasTools) return finish(/压缩|摘要|总结/.test(last) && total > 3000 ? '到目前为止：任务按计划推进，已核对若干批次。' : '按计划推进，正在核对下一批');
  const from = messages.findLastIndex(message => message.role === 'user'), fresh = from === messages.length - 1;
  const said = messages.filter(message => message.role === 'user').map(textOf).join('\n');
  const who = /巡检轮/.test(said) ? 'round' : (NAMES.find(([, name]) => said.includes(name)) || ['C'])[0];
  if (fresh) turnsOf[who] += 1;
  const turn = turnsOf[who]; unanswered.delete(who);
  if (who === 'round') return finish(calm ? `第 ${turn} 轮巡检：三条线程都停着，没有新的一段，没有报错。` : `第 ${turn} 轮巡检：三条线程都在推进，没有报错。`);
  if (turn % 20 === 7 && fresh) return unanswered.add(who) && [...toolCallFrames('request_user_input', { questions: [{ id: 'q' + turn, header: '写法', question: '差异项放在正文里还是放附表?', answerMode: 'single', options: [{ id: 'main', label: '正文' }, { id: 'app', label: '附表' }], allowOther: true }] }, `call_q_${who}_${turn}`), usageFrame({ prompt_tokens: total, completion_tokens: 60 })];
  return finish(`第 ${turn} 段做完了。\n${prose(1800 + random(3200))}\n下一段可以接着做。`);
}
function steward(req, messages, total, finish) {
  const from = messages.findLastIndex(message => message.role === 'user'), after = messages.slice(from + 1), whole = textOf(messages[from]);
  const cut = whole.indexOf('[本条消息发送于'), own = cut < 0 ? whole : whole.slice(0, cut);
  const results = after.filter(message => message.role === 'tool').map(textOf), step = after.filter(message => message.role === 'assistant').length;
  const refused = after.at(-1)?.role === 'tool' && /"ok":\s*false[^}]*?"error":\s*"([a-z_.]+)"/.exec(results.at(-1));
  if (refused) toolErrors.push(refused[1]);
  if (!step) wakes.push({ at: now, tokens: total, doneAt: 0 });
  lastRequest = req.body;
  const wake = wakes.at(-1), done = say => { wake.doneAt = Date.now(); return finish(JSON.stringify({ say, why: '收件箱与总览', acts: [], actions: [] })); };
  const call = (name, args) => [...toolCallFrames(name, args, `call_${wakes.length}_${step}`), usageFrame({ prompt_tokens: total, completion_tokens: 80 })];
  if (own.startsWith('帮我起三条任务')) {
    if (step >= 1 && step <= 3) threads[NAMES[step - 1][0]] = sessionIn(results.at(-1));
    if (step < 3) return call('steward_thread_new', { title: NAMES[step][2], brief: { userText: FIRST, goal: `${NAMES[step][1]}：${NAMES[step][2]}，分段做，每段交一次` } });
    if (step === 3) return call('steward_schedule_create', { title: '半小时巡检', schedule: { kind: 'cron', expr: '*/30 * * * *' }, payload: { kind: 'prompt', text: '巡检轮：看一眼三条任务线程的进展，有问题就说。' }, permissionMode: 'auto', userQuote: '每半小时巡检一次' });
    scheduleId = (/"id":\s*"(sch_[a-z0-9]+)"/i.exec(results.at(-1)) || [])[1] || '';
    return done('三条都起好了，半小时巡检一次。');
  }
  if (own.startsWith(TOTAL.slice(0, 8))) return done(PROMISE + '。');
  if (own.startsWith(MORE)) return done(`都在往前走。${prose(3600)}`);
  if (own.startsWith(LEAVE)) left = true;
  if (own.startsWith(LEAVE)) return step ? done('好，不动它。') : call('steward_agreement', { action: 'add', kind: 'hold', sessionId: threads.B, quote: LEAVE });
  if (/这一次由你自己看/.test(own)) {                          // a look of its own; it forgets what was agreed and wants to send the thread on
    if (step < (left ? 2 : 1)) return step ? call('steward_thread_continue', { sessionId: threads.B, message: '接着做下一段。' }) : call('steward_thread_status', { sessionId: threads.A });
    if (!/空字串/.test(own)) return done('看过了，三条都停着，没有要你管的。');
    wake.doneAt = Date.now(); return finish(JSON.stringify({ say: '', why: '', acts: [], actions: [] }));
  }
  if (!own.startsWith('[收件箱]')) for (const wish of WISHES) if (own.includes(wish)) heard.add(wish);
  if (!own.startsWith('[收件箱]')) return done(WISHES.some(wish => own.includes(wish)) ? '好，记住了。' : '都在往前走，最近一段刚交上来。');
  const due = /到点了\(任务 id (sch_[a-z0-9]+)/i.exec(own);
  if (due) return step ? done('巡检安排好了。') : call('steward_schedule_run_now', { id: due[1], ...(threads.round ? { sessionId: threads.round } : {}) });
  // The threads that ask, not the first one that the notice names: "B is done, C asks" is one notice, and an answer to B left C waiting for good.
  const asking = ['A', 'B', 'C'].filter(key => threads[key] && new RegExp(`needs_you · .*${threads[key]}`).test(own));
  if (asking.length) return step < asking.length ? call('steward_thread_continue', { sessionId: threads[asking[step]], message: '附表', answerBasis: { judgement: '只是排版怎么放，附表更清楚。' } }) : done('写法的问题已经替你定了：放附表。');
  const mentioned = own.match(/sess_[a-z0-9]+/gi) || [];
  if (calm && /第 \d+ 轮巡检/.test(own)) {
    const next = threads[['A', 'B', 'C'][turnsOf.round % 3]];
    if (step === 0) return call('steward_thread_status', { sessionId: next });
    if (step === 1 && turnsOf.round % 4 === 0) return call('steward_thread_read', { sessionId: next, tail: 2, maxChars: 4000 });
    if (!/空字串/.test(own)) return done('看过了，三条都停着，没有要你管的。');      // it is told to write one line, or that it may leave it out
    wake.doneAt = Date.now(); return finish(JSON.stringify({ say: '', why: '', acts: [], actions: [] }));
  }
  if (/第 \d+ 轮巡检/.test(own)) {
    threads.round ||= mentioned.find(id => !Object.values(threads).includes(id)) || '';
    const next = threads[['A', 'B', 'C'][turnsOf.round % 3]], deep = turnsOf.round % 4 === 0;
    if (step === 0) return call('steward_thread_status', { sessionId: next });
    if (step === 1 && deep) return call('steward_thread_read', { sessionId: next, tail: 6, maxChars: 12000 });
    if (step === (deep ? 2 : 1)) return call('steward_thread_continue', { sessionId: next, message: '接着做下一段。' });
    return done(`都在往前走，没有要你管的。${prose(3600)}`);        // a talkative model: the talk fills up faster, so more summaries fit into a minute
  }
  if (step === 0 && mentioned[0]) return call('steward_thread_status', { sessionId: mentioned[0] });
  return done(`又交了一段，还差几段。${prose(3600)}`);
}

// ── the server and its clock ──
let server = null, port = 0, question = 0;
const waiting = new Map();
const clock = message => new Promise((resolve, reject) => {
  const id = ++question, timer = setTimeout(() => { waiting.delete(id); reject(new Error('the server does not answer the clock')); }, 20000);
  waiting.set(id, reply => { clearTimeout(timer); now = reply.now; resolve(reply); });
  server.send({ ...message, id });
});
const token = () => { try { return JSON.parse(fs.readFileSync(path.join(DATA, 'runtime.json'), 'utf8')).token || ''; } catch { return ''; } };
async function request(method, route, body) {
  const reply = await fetch(`http://127.0.0.1:${port}${route}`, { signal: AbortSignal.timeout(60000), method, headers: { 'x-wcw-token': token(), ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: reply.status, text: await reply.text() };
}
const say = message => request('POST', '/api/steward/message', { message });
async function until(done, ms) { for (const end = Date.now() + ms; Date.now() < end; await sleep(15)) if (done()) return true; return done(); }
function firesOfTheRound() {
  try {
    return fs.readFileSync(path.join(DATA, 'scheduler', 'fires-v1.ndjson'), 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line)).filter(row => row.taskId === scheduleId && row.phase === 'reconciled');
  } catch { return []; }
}
const rowsOf = (...name) => { try { return fs.readFileSync(path.join(DATA, ...name), 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line)); } catch { return []; } };
// The numbers of the inbox that stand in more than one note that was answered and carried out (13p stewardStampReply).
function toldTwice() {
  const told = new Map(); let note = [];
  for (const row of rowsOf('sessions', 'steward.messages.ndjson')) {
    if (row.role === 'user') note = row.meta?.origin === 'inbox' ? (row.meta.inboxSeqs || []).filter(Boolean) : [];
    else if (row.role === 'assistant' && row.steward) { for (const seq of note) told.set(seq, (told.get(seq) || 0) + 1); note = []; }
  }
  return { told: told.size, twice: [...told].filter(row => row[1] > 1).map(row => row[0]) };
}
const roundsLeftOut = () => firesOfTheRound().filter(row => row.outcome === 'skipped').length;
async function start(fake) {
  fs.writeFileSync(path.join(DATA, 'config.json'), JSON.stringify({
    configSchema: 7, activeProvider: 'fake', engineMode: 'interactive', permissionMode: 'auto', includeWorkbenchMcp: false, defaultWorkspace: WORK, recentWorkspaces: [], locale: 'zh-CN',
    subagentMaxPerTurn: 0, killOnDisconnect: false, autoImportClaudeCodeMcp: false, desktopMcp: { enabled: false, autodetect: false }, stewardEnabledV1: true, schedulerEnabledV1: true, stewardWorkspaceRoot: path.join(ROOT, 'Ruyi'),
    stewardMaxTurnsPerHour: 120, stewardMaxCostPerDay: 0, stewardGlobalMaxTurnsPerHour: 2000, stewardGlobalMaxCostPerDay: 0,
    providers: [{ id: 'fake', label: 'Fake', type: 'openai-compat', baseUrl: fake.url, apiKey: 'k', model: 'fake-model', models: [{ id: 'fake-model', label: 'Fake' }], contextWindow: WINDOW }],
  }));
  const midnight = new Date(); midnight.setDate(midnight.getDate() + 1); midnight.setHours(0, 5, 0, 0);
  return launch(midnight - Date.now());
}
async function launch(offset) {
  port = await getFreePort();
  server = cp.spawn(process.execPath, ['--expose-gc', '--require', path.join(__dirname, 'lib', 'steward-clock.cjs'), 'app/server.js', 'serve', '--port', String(port)], { cwd: path.join(__dirname, '..', 'ruyi-workbench'), windowsHide: true, stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
    env: { ...process.env, RUYI_HOME: DATA, WIN_CLAUDE_WORKBENCH_HOME: DATA, STEWARD_CLOCK_OFFSET_MS: String(offset), WCW_SCHEDULER_TICK_MS: '100', WCW_TEST_SCHEDULE_DISPATCH_WAIT_MS: '20000' } });
  server.stderr.on('data', data => { if (process.env.SHOW) process.stdout.write('[server] ' + data); });
  server.on('message', reply => { waiting.get(reply.id)?.(reply); waiting.delete(reply.id); });
  for (let i = 0; i < 400; i++) {
    if (await request('GET', '/api/status').then(reply => reply.status === 200, () => false)) return clock({});
    await sleep(100);
  }
  throw new Error('the server did not start');
}

// One half hour: the round is due, it runs, the steward sends one thread on; seven minutes later that thread hands in its part.
async function halfHour() {
  const HALF = 30 * 60 * 1000, woken = wakes.length, leftOut = roundsLeftOut(), rounds = firesOfTheRound().length;
  await clock({ advance: HALF - (now % HALF) + 5000 });
  // The round itself has to be over before the clock goes on. The first wake only asks the steward which thread takes it: a clock that ran on from
  // there brought the next half hour while the round was still at work, and that half hour then had none (20 to 25 of 26, the fewest on an idle computer).
  const heard = await until(() => firesOfTheRound().length > rounds && ((wakes.length > woken && wakes.at(-1).doneAt) || roundsLeftOut() > leftOut), 20000);
  if (!heard) return false;
  await clock({ advance: 7 * 60 * 1000 });
  if (roundsLeftOut() === leftOut) await until(() => wakes.length > woken + 1 && wakes.at(-1).doneAt, 5000);
  return true;
}
// Half hours in which the round finds nothing. Returns what they have added to the history (seen in two sentences of the person around them) and cost.
async function quietRounds(rounds) {
  // Nothing of the busy part may reach into the calm one: no thread waits for an answer, and the talk has room, so that no summary falls into these rounds.
  await until(() => !unanswered.size && wakes.at(-1).doneAt, 20000); ok(!unanswered.size, `[frame] no thread waits for an answer when the calm part begins (${[...unanswered].join(', ') || 'none'})`); calm = true;
  for (let i = 0; i < 12 && wakes.at(-1).tokens > WINDOW * 0.48; i++) await say(MORE);
  const size = async () => { await sleep(300); await say('没事，随便问一句。'); return { tokens: historyNow, summaries: compactions.length }; };   // 300: a person who speaks into a round stops it, and it is done again
  if (OWN_LOOK) await ownLook('半小时巡检'); else await halfHour();
  const before = await size(), from = { ...spent };
  for (let i = 0; i < rounds; i++) {
    const woken = wakes.length, ran = firesOfTheRound().length; await clock({ advance: 30 * 60 * 1000 - (now % (30 * 60 * 1000)) + 5000 });
    if (!await until(() => (OWN_LOOK ? firesOfTheRound().length > ran : wakes.length > woken && wakes.at(-1).doneAt), 20000)) break;   // a look of its own ends with the wake: the clock does not go on in the middle of it
    await sleep(60);                                          // the answer is stored
  }
  const cost = Object.fromEntries(Object.keys(spent).map(key => [key, spent[key] - from[key]])), after = await size();
  const lines = quietLines();
  return { rounds, more: Math.round(after.tokens - before.tokens), summaries: after.summaries - before.summaries, history: Math.round(after.tokens), lines, requests: cost.requests, yuanPerDay: Math.round(yuan(cost) / rounds * 48 * 100) / 100, withoutCachePerDay: Math.round(cost.tokens * 2 / 1e6 / rounds * 48 * 100) / 100 };
}
// From now on the steward itself looks every half hour, and the task that ran in a thread rests.
async function ownLook(title) {
  await request('PATCH', '/api/scheduler/tasks/' + scheduleId, { enabled: false });
  const made = await request('POST', '/api/scheduler/tasks', { title, schedule: { kind: 'cron', expr: '*/30 * * * *' }, payload: { kind: 'prompt', text: '看一眼三条线程，有卡住的就说。' }, target: { mode: 'new-session', steward: true } });
  scheduleId = JSON.parse(made.text).task.id;
}
// One night: what he has said about a thread, looks of the steward itself, the program closed for two hours in between, the report in the morning.
async function night() {
  const HALF = 30 * 60 * 1000, api = async (...args) => JSON.parse((await request(...args)).text), sent = turnsOf.B; calm = true;
  await say(LEAVE); const size = historyNow; await ownLook('夜里看一眼');
  const look = async (before = firesOfTheRound().length) => { await clock({ advance: HALF - (now % HALF) + 5000 }); return until(() => firesOfTheRound().length > before, 20000); };
  for (let i = 0; i < 6; i++) await look();
  await sleep(300); await clock({}); const ran = firesOfTheRound().length; killOwnTree(server); await until(() => server.exitCode !== null || server.signalCode !== null, 5000);
  await launch(now + 4 * HALF - Date.now()); await until(() => firesOfTheRound().length > ran, 20000);              // of the four that are due by now one is made up for
  for (let i = 0; i < 2; i++) await look();
  await sleep(300); const visit = await api('POST', '/api/steward/visit', {}), { away } = visit, talk = await api('GET', '/api/steward/talks?upTo=' + encodeURIComponent(visit.visit.startedAt));
  await say('早上好。');
  return { looks: firesOfTheRound().map(row => row.outcome + (row.error ? ':' + row.error : '')), sentOn: turnsOf.B - sent, more: Math.round(historyNow - size), lines: quietLines(), newVisit: visit.newVisit, unread: away.unread, still: away.still.map(row => row.why), tasks: away.tasks.map(row => [row.title, row.counts]),
    did: away.did.map(row => [row.tool, ...row.threads.map(one => one.title)]), threads: away.threads.map(row => [row.title, row.rounds]), rawTalk: talk.messages.filter(row => !row.text.trim() || /^\{"say":""/.test(row.text)).length };
}
const quietLines = () => lastRequest.messages.map(textOf).flatMap(text => (/^\[收件箱\].*定时巡检 (\d+) 次/.exec(text) || []).slice(1).map(Number));
function check(name, good, label) {
  if (!NOT_YET.has(name) || process.env.STEWARD_LONG_RUN_STRICT === '1') return ok(good, `[${name}] ${label}`);
  if (good) return t.fail(`[${name}] ${label} - this works now: take "${name}" out of NOT_YET in this file`);
  console.log(`NOT YET [${name}] ${label}`);
}

(async () => {
  const startedAt = Date.now(), samples = [];
  const fake = await startFakeProvider({ handler: req => { try { return answer(req); } finally { fake.requests.length = 0; } } });
  try {
    await start(fake);
    const sample = async () => { const at = await clock({ gc: true }); samples.push({ wakes: wakes.length, heapMB: Math.round(at.heap / 1048576), rssMB: Math.round(at.rss / 1048576) }); };
    await say(FIRST);
    await until(() => scheduleId && wakes.at(-1)?.doneAt, 10000);
    ok(scheduleId && threads.A && threads.B && threads.C, '[set up] three threads and a round every half hour');
    await sample();
    let halfHours = 0, silent = 0, talked = 0;
    while (halfHours < HALF_HOURS && (!LONG_WAKES || wakes.length < LONG_WAKES) && silent < 3) {
      halfHours += 1;
      silent = await halfHour() ? 0 : silent + 1;
      if (halfHours === 1) await say(TOTAL);
      if (halfHours % WISH_EVERY === 0) { await say(talked < WISHES.length ? WISHES[talked] : CHAT[talked % CHAT.length]); talked += 1; }
      else if (!LONG_WAKES && talked > WISHES.length) { await say(CHAT[halfHours % CHAT.length]); }
      if (LONG_WAKES && wakes.length - samples.at(-1).wakes >= 40) { await sample(); console.log(JSON.stringify(samples.at(-1))); }
    }
    await sample();
    if (QUIET_ONLY) {
      const quiet = await quietRounds(QUIET); console.log(JSON.stringify(quiet)); const most = 1000 * Math.ceil(QUIET / 50);   // once a day the steward is asked which thread takes the round: that is an act and stays
      check('quiet', quiet.more < most, `${QUIET} rounds in which nothing happened add less than ${most} tokens to the history (${quiet.more})`); ok(quiet.requests >= QUIET, `[frame] every round was held (${quiet.requests} requests)`);
      return;
    }
    const seconds = Math.round((Date.now() - startedAt) / 1000), messages = lastRequest.messages, summaries = new Set(compactions.map(row => row.wake)).size;
    const rounds = firesOfTheRound(), held = rounds.filter(row => row.outcome === 'succeeded').length, kept = WISHES.filter(wish => holds(messages, wish)), said = WISHES.filter(wish => heard.has(wish)), once = toldTwice(), silentThreads = rowsOf('steward', 'inbox-v1.ndjson').filter(row => row.payload?.errorClass === 'idle_timeout').length;
    const result = { seconds, halfHours, wakes: wakes.length, summaries, rounds: { due: halfHours, held, leftOut: roundsLeftOut() }, wishes: { said: said.length, kept }, turnsOf, toolErrors, tokens: wakes.map(row => Math.round(row.tokens)), samples };
    console.log(JSON.stringify(result));
    if (OUT) { fs.mkdirSync(OUT, { recursive: true }); fs.writeFileSync(path.join(OUT, 'result.json'), JSON.stringify(result, null, 1)); fs.writeFileSync(path.join(OUT, 'last-request.json'), JSON.stringify(lastRequest, null, 1)); }

    ok(silent === 0 && halfHours >= (LONG_WAKES ? 1 : HALF_HOURS), `[frame] every half hour was answered by the server (${halfHours}, silent at the end: ${silent})`);
    ok(summaries >= FEWEST_COMPACTIONS, `[frame] the talk was summarised ${summaries} times (at least ${FEWEST_COMPACTIONS}: a wish is still there after five)`);
    ok(fake.errors.length === 0, `[frame] the played models had no mistake of their own${fake.errors.length ? ': ' + fake.errors[0].stack : ''}`);
    ok(toolErrors.every(code => code === 'propose_required'), `[frame] no tool of the steward was refused apart from one it has to leave to the person (${[...new Set(toolErrors)].join(', ') || 'none'})`);
    ok(holds(messages, RULE), '[frame] the rule in the very first message is still there');
    ok(holds(messages, PROMISE), '[frame] the promise that the summary carries on is still there');
    ok(said.length === WISHES.length, `[frame] all ${WISHES.length} wishes reached the steward (${said.length})`);
    ok(silentThreads === 0, `[frame] the jumps of the clock were not taken for silence of a working thread (${silentThreads})`);
    ok(once.told > 0 && once.twice.length === 0, `[once] no event of the inbox was told in two turns that succeeded (${once.told} told, twice: ${once.twice.join(', ') || 'none'})`);
    check('words', kept.length === WISHES.length, `the last request holds all ${WISHES.length} wishes that were said on the way (${kept.length})`);
    check('quiet', shortened, 'an old notice of the inbox reached the model with its headings only');
    const quiet = await quietRounds(QUIET);
    check('quiet', quiet.more < 1000 && quiet.summaries === 0 && quiet.lines.at(-1) === QUIET, `${QUIET} rounds in which nothing happened are one line of the history and add less than 1000 tokens (${JSON.stringify(quiet)})`);
    check('rounds', held === halfHours, `the round was held in every one of the ${halfHours} half hours (${held}; left out: ${roundsLeftOut()})`);
    const one = await night(); console.log(JSON.stringify(one));
    check('night', one.looks.length === 9 && one.looks.every(row => row === 'succeeded') && one.lines.at(-1) === 9 && one.more < 1000, `nine looks of the steward itself, over a start, are one line of the history (${one.looks.join(', ')}; lines ${one.lines.join(', ')}; ${one.more} tokens more)`);
    check('night', one.sentOn === 0 && !one.did.some(([, ...names]) => names.includes(NAMES[1][2])), `the thread that he said to leave alone was not sent on, and nobody tells him that anything was done to it (${JSON.stringify(one.did)})`);
    check('night', one.newVisit && !one.unread.length && one.still.includes('closed') && JSON.stringify(one.tasks) === JSON.stringify([['夜里看一眼', { missed: 3 }]]) && one.rawTalk === 0, `in the morning he hears that Ruyi was closed and that three looks were missed; earlier talk shows no silent answer (${JSON.stringify(one)})`);
  } catch (error) { t.fail('fatal: ' + (error && error.stack || error)); }
  finally {
    if (server) killOwnTree(server);
    await fake.close();
    await sleep(300);
    try { fs.rmSync(ROOT, { recursive: true, force: true, maxRetries: 5 }); } catch { /* a file of the server is still open: the folder is in the temporary one */ }
  }
  t.done({ exit: true });
})();
