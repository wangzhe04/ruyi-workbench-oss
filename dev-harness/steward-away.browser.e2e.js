'use strict';
// Plan 170-7 and 170-9 on the page: a person comes back to the steward after a night. What they are told, in both languages, wide and narrow; that a
// reload does not lose it; the way to earlier talk; and a page that stayed open all night, which tells it as soon as somebody moves.
// RUYI_SHOTS=<folder> keeps the pictures.
require('./lib/self-isolate-home.js');
const fs = require('node:fs'), path = require('node:path');
const { createRunner } = require('./lib/harness');
const { startBrowserFixture, sleep } = require('./lib/browser-fixture');
const run = createRunner('STEWARD AWAY BROWSER'), { ok } = run;
const HOUR = 3600000, MIN = 60000, iso = ms => new Date(ms).toISOString();
const NAMES = ['整理合同清单并按供应商归类', '核对供应商报价', '写月度分析'];
const ids = {};
let fx, left = 0;

async function seed({ home, work }) {
  process.env.RUYI_HOME = process.env.WIN_CLAUDE_WORKBENCH_HOME = home;
  const srv = require('./lib/server-internals').loadServerInternals(['createSession', 'saveSession']);
  const now = Date.now(), steward = path.join(home, 'steward'), at = h => iso(left + h * HOUR);
  left = now - 9.3 * HOUR;
  for (const dir of [steward, path.join(home, 'usage'), path.join(home, 'scheduler')]) fs.mkdirSync(dir, { recursive: true });
  const write = (file, rows) => fs.writeFileSync(file, rows.map(row => JSON.stringify(row)).join('\n') + '\n');
  for (const [i, title] of NAMES.entries()) {
    const session = await srv.createSession({ title, cwd: work });
    Object.assign(session, { title, titleSource: 'user', launchedBy: 'steward', stewardWatch: false, turnSeq: 12, summary: ['前两家已经对完，差额在附表里。', '第三家的报价表打不开，要你看一眼。', '写到了第四节，还差结论。'][i],
      stewardLastTurn: { seq: 12, ok: i !== 1, at: at(8) }, messages: [{ role: 'user', content: title, createdAt: at(-1), turnSeq: 12 }, { role: 'assistant', content: '做完一段。', createdAt: at(8), turnSeq: 12 }] });
    await srv.saveSession(session); ids[title] = session.id;
  }
  const talk = [];
  for (let i = 0; i < 40; i++) talk.push({ role: i % 2 ? 'assistant' : 'user', content: i % 2 ? `好，第 ${i} 句我记下了。` : `昨天说的第 ${i} 句`, createdAt: iso(left - 2 * HOUR + i * MIN), turnSeq: 1 + (i >> 1) });
  await srv.saveSession({ id: 'steward', kind: 'steward', title: 'x', turnSeq: 20, schemaVersion: 1, createdAt: talk[0].createdAt, updatedAt: at(0), cwd: home, permissionMode: 'steward', providerHistory: [], attachments: [], messages: talk });
  let seq = 0;
  const row = (id, turn, h, kind = 'done') => ({ inboxSeq: ++seq, kind, sessionId: id, missionId: id, runId: '', seq: turn, at: at(h), payload: { source: 'session_turn', turnSeq: turn, summary: 'x' }, count: 1 });
  const rows = [];
  for (let turn = 1; turn <= 12; turn++) rows.push(row(ids[NAMES[0]], turn, turn * 0.6));
  rows.push(row(ids[NAMES[1]], 4, 2), row(ids[NAMES[1]], 5, 3, 'failed'), row(ids[NAMES[2]], 7, 5));
  write(path.join(steward, 'inbox-v1.ndjson'), rows);
  fs.writeFileSync(path.join(steward, 'cursor-v1.json'), JSON.stringify({ schema: 1, inboxSeq: seq, start: 'start_before', updatedAt: at(8), sources: {} }));
  fs.writeFileSync(path.join(steward, 'visit-v1.json'), JSON.stringify({ schema: 1, seenAt: iso(left), startedAt: at(-2), inboxSeq: 0, away: null, alive: iso(now - 50 * MIN), still: [{ why: 'model', from: at(3), to: at(4.5), more: 'network_down' }, { why: 'asleep', from: at(6), to: at(6.7), more: '' }] }));
  const did = (tool, h, sessionId = '') => ({ seq: 1, at: at(h), tool, args: {}, targetSessionId: sessionId, permissionMode: '', mayAct: 'auto', undoRef: null, basis: {} });
  write(path.join(steward, 'decisions-v1.ndjson'), [1, 2, 3, 4, 5].map(h => did('steward_thread_continue', h, ids[NAMES[0]])).concat(did('steward_thread_continue', 4, ids[NAMES[1]]), did('steward_decide', 5, ids[NAMES[2]]), did('steward_quick_ask', 5)));
  write(path.join(home, 'scheduler', 'fires-v1.ndjson'), [['skipped', 'grace_expired'], ['skipped', 'grace_expired'], ['failed', 'x']].map(([outcome, error], i) => ({ seq: i + 1, at: at(i + 1), taskId: 'sch_1', title: '半小时巡检', occurrenceKey: 'k' + i, phase: 'reconciled', outcome, error })));
  const cost = (h, sum, currency = 'CNY') => ({ ts: at(h), sessionId: 'steward', engine: 'openai', provider: 'p', model: 'm', inTok: 60000, outTok: 900, cachedInTok: 0, cost: sum, currency, costTrusted: true, estimated: false, turnSeq: 1, kind: 'aux', note: 'steward' });
  for (const entry of [cost(1, 1.2), cost(8, 1.6), cost(9.2, null, null)]) fs.appendFileSync(path.join(home, 'usage', entry.ts.slice(0, 7) + '.jsonl'), JSON.stringify(entry) + '\n');
}

const FEED = `(() => { const feed = document.getElementById('stewardFeed'); return feed && feed.querySelector('.steward-away') ? { text: feed.innerText, reports: feed.querySelectorAll('.steward-away').length,
  earlier: feed.querySelector('.steward-earlier > button')?.textContent || '', rows: feed.querySelectorAll('.steward-earlier-rows > *').length, wide: feed.scrollWidth - feed.clientWidth,
  spent: document.getElementById('stewardSpent').innerText, threads: [...feed.querySelectorAll('.steward-away-thread')].map(node => node.title), top: Math.round(feed.querySelector('.steward-away').getBoundingClientRect().top - feed.getBoundingClientRect().top) } : null; })()`;
const words = locale => JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'ruyi-workbench', 'app', 'public', 'locales', locale + '.json'), 'utf8'));
const SHOTS = process.env.RUYI_SHOTS || '';
const shot = async name => { if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await sleep(400); fs.writeFileSync(path.join(SHOTS, name + '.png'), await fx.screenshot()); } };
// Somebody moves the mouse, more than a minute after the page has last told it.
const move = () => fx.evaluate(`(() => { const real = window.__realNow ||= Date.now.bind(Date); window.__shift = (window.__shift || 0) + 120000; Date.now = () => real() + window.__shift; document.dispatchEvent(new PointerEvent('pointermove', { bubbles: true })); return document.hasFocus(); })()`);

(async () => {
  try {
    fx = await startBrowserFixture({ prefix: 'ruyi-steward-away-', ok, config: { theme: 'light', stewardProviderId: 'fake', schedulerEnabledV1: true, desktopMcp: { enabled: false, autodetect: false } }, beforeServe: seed });
    const zh = words('zh-CN'), en = words('en-US');
    await fx.setLens('steward');
    const first = await fx.waitForEval(FEED);
    ok(first && first.text.includes(zh['stewardShell.chat.greeting']) && first.reports === 1, 'A1 the report stands under the greeting');
    ok(first.text.includes('做了 12 轮') && NAMES.every(name => first.threads.includes(name)), 'A2 thread by thread, with the name and the number of rounds: ' + JSON.stringify(first.threads));
    ok(/¥2\.80 \+ .*token/.test(first.text) && first.text.indexOf('花了') < first.text.indexOf(zh['stewardShell.away.threads']), 'A3 what the steward cost while nobody was here stands above everything else, requests without a price are not told as 0');
    ok(/花了 ¥2/.test(first.spent), `A4 what it cost today stands at the head of the page as well (${first.spent})`);
    ok(first.text.includes(zh['stewardShell.retry.down']) && first.text.includes(zh['stewardShell.away.still.asleep']) && first.text.includes(zh['stewardShell.away.still.closed']), 'A5 from when to when it stood still, and why');
    ok(first.text.includes('半小时巡检：错过 2 次、没做成 1 次'), 'A6 the scheduled task that did not run');
    ok(!/\[stewardShell|\{\{|undefined|NaN|sess_/.test(first.text), 'A7 no gaps in the sentences and no numbers of threads');
    ok(first.earlier === zh['stewardShell.away.earlier'] && !first.text.includes('昨天说的'), 'A8 earlier talk is offered and not shown');
    await shot('zh-1280');
    await fx.resize(375, 812); await fx.reload(); const narrow = await fx.waitForEval(FEED); await sleep(600);
    ok(narrow && narrow.wide <= 1 && await fx.evaluate(`document.documentElement.scrollWidth <= 376`), `A9 nothing is cut off at 375 (${narrow && narrow.wide})`);
    ok((await fx.evaluate(FEED)).top >= 0, 'A10 a report that is longer than the page is shown from its beginning');
    await shot('zh-375');

    await fx.request('POST', '/api/config', { locale: 'en-US' }); await fx.resize(1280, 900); await fx.reload();
    const again = await fx.waitForEval(FEED);
    ok(again && again.reports === 1 && again.text.includes('rounds: 12') && again.text.includes(en['stewardShell.away.stood']), 'B1 a reload does not lose the report; it is there in English');
    ok(!/[\u4e00-\u9fff]/.test(again.text.replace(/“[^”]*”|整理合同清单并按供应商归类|核对供应商报价|写月度分析|半小时巡检|前两家.*?。|第三家.*?。|写到了.*?。/g, '')), 'B2 no Chinese between the names: ' + (again.text.match(/[\u4e00-\u9fff].{0,20}/g) || []).slice(0, 4).join(' | '));
    await shot('en-1280');
    await fx.resize(375, 812); await fx.reload(); await fx.waitForEval(FEED); await sleep(600);
    ok((await fx.evaluate(FEED)).wide <= 1, 'B3 nothing is cut off at 375 in English'); await shot('en-375');
    await fx.resize(1280, 900);

    const press = `document.querySelector('.steward-earlier > button')?.click(), true`, count = async n => fx.waitForEval(`(${FEED}).rows >= ${n} ? ${FEED} : null`, 150);
    await fx.evaluate(press); const half = await count(30);
    ok(half && half.rows === 30 && half.earlier, 'C1 the first piece of earlier talk, and the button stays');
    ok(await fx.evaluate(`(() => { const feed = document.getElementById('stewardFeed').getBoundingClientRect(), last = document.querySelector('.steward-earlier-rows').lastElementChild.getBoundingClientRect(); return last.top >= feed.top && last.bottom <= feed.bottom; })()`), 'C1b and it is in view');
    await shot('en-1280-earlier');
    await fx.evaluate(press); const whole = await count(40);
    const said = await fx.evaluate(`[...document.querySelectorAll('.steward-earlier-rows .steward-msg-user .steward-say')].map(node => node.textContent)`);
    ok(whole && !whole.earlier && said.length === 20 && said[0] === '昨天说的第 0 句' && new Set(said).size === 20, 'C2 then the rest: in order, nothing twice, and the button goes');

    // The page stays open. The person is away for three hours; the steward goes on.
    const back = async () => { const file = path.join(fx.home, 'steward', 'visit-v1.json'), kept = JSON.parse(fs.readFileSync(file, 'utf8')); fs.writeFileSync(file, JSON.stringify({ ...kept, seenAt: iso(Date.now() - 3 * HOUR) })); };
    ok(await fx.restart(back), 'D0 the server is back');
    await fx.waitForEval(`fetch('/health').then(r => r.ok)`);
    await sleep(1500);
    const focused = await move();
    const later = await fx.waitForEval(`(() => { const now = ${FEED}; return now && /, 3 h 0 min\\./.test(now.text) ? now : null; })()`, 200);
    ok(later && later.reports === 1, `D1 a page that was open all the time tells it as soon as somebody moves, in place of the old report (focus ${focused})`);
    ok(later && later.rows === 40, 'D2 and what was on the page stays');
    await move(); await sleep(800);
    ok((await fx.evaluate(FEED)).reports === 1, 'D3 once');
    ok(fx.exceptions.length === 0, 'E1 no uncaught exceptions: ' + fx.exceptions.join(' | '));
  } catch (error) { run.fail(error.stack || error); }
  finally { if (fx) await fx.close(); run.done(); }
})();
