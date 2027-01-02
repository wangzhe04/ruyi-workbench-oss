'use strict';
// Plan 170-7 and 170-9 on the page: a person comes back to the steward after a night. What they are told, in both languages, wide and narrow; that a
// reload does not lose it; the way to earlier talk; a page that stayed open all night, which tells it as soon as somebody moves; and what the person
// said and pressed themselves, through the real server and its real start.
// RUYI_SHOTS=<folder> keeps the pictures.
require('./lib/self-isolate-home.js');
const fs = require('node:fs'), path = require('node:path');
const { createRunner } = require('./lib/harness');
const { startBrowserFixture, sleep } = require('./lib/browser-fixture');
const run = createRunner('STEWARD AWAY BROWSER'), { ok } = run;
const HOUR = 3600000, MIN = 60000, iso = ms => new Date(ms).toISOString();
const NAMES = ['整理合同清单并按供应商归类', '核对供应商报价', '写月度分析'];
const ids = {};
let fx, left = 0, acts = [];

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
  const did = (tool, h, sessionId = '') => ({ seq: 1, at: at(h), tool, args: {}, targetSessionId: sessionId, permissionMode: '', mayAct: 'auto', undoRef: null, basis: {}, pressed: false });
  write(path.join(steward, 'decisions-v1.ndjson'), [1, 2, 3, 4, 5].map(h => did('steward_thread_continue', h, ids[NAMES[0]])).concat(did('steward_thread_continue', 4, ids[NAMES[1]]), did('steward_decide', 5, ids[NAMES[2]]), did('steward_quick_ask', 5)));
  write(path.join(home, 'scheduler', 'fires-v1.ndjson'), [['skipped', 'grace_expired'], ['skipped', 'grace_expired'], ['failed', 'x']].map(([outcome, error], i) => ({ seq: i + 1, at: at(i + 1), taskId: 'sch_1', title: '半小时巡检', occurrenceKey: 'k' + i, phase: 'reconciled', outcome, error })));
  const used = (h, more) => ({ ts: at(h), sessionId: 'steward', engine: 'openai', provider: 'p', model: 'm', inTok: 60000, outTok: 900, cachedInTok: 0, estimated: false, turnSeq: 1, kind: 'aux', note: 'steward', ...more });
  for (const entry of [used(1, { cost: 1.2, currency: 'CNY', costTrusted: true }), used(8), used(9.2)]) fs.appendFileSync(path.join(home, 'usage', entry.ts.slice(0, 7) + '.jsonl'), JSON.stringify(entry) + '\n');
}

// The page of the steward is laid out unseen first ([data-boot]); its innerText is empty until it shows.
const FEED = `(() => { const feed = document.getElementById('stewardFeed'); return feed && feed.querySelector('.steward-away') && feed.checkVisibility({ visibilityProperty: true }) ? { text: feed.innerText, reports: feed.querySelectorAll('.steward-away').length,
  own: [...feed.querySelectorAll('.steward-msg-user .steward-say')].map(node => node.textContent), earlier: feed.querySelector('.steward-earlier > button')?.textContent || '', rows: feed.querySelectorAll('.steward-earlier-rows > *').length, wide: feed.scrollWidth - feed.clientWidth,
  spent: document.getElementById('stewardSpent').innerText, threads: [...feed.querySelectorAll('.steward-away-thread')].map(node => node.title), top: Math.round(feed.querySelector('.steward-away').getBoundingClientRect().top - feed.getBoundingClientRect().top) } : null; })()`;
const words = locale => JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'ruyi-workbench', 'app', 'public', 'locales', locale + '.json'), 'utf8'));
const SHOTS = process.env.RUYI_SHOTS || '';
const shot = async name => { if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await sleep(400); fs.writeFileSync(path.join(SHOTS, name + '.png'), await fx.screenshot()); } };
// Somebody moves the mouse, more than a minute after the page has last told it.
const move = () => fx.evaluate(`(() => { const real = window.__realNow ||= Date.now.bind(Date); window.__shift = (window.__shift || 0) + 120000; Date.now = () => real() + window.__shift; document.dispatchEvent(new PointerEvent('pointermove', { bubbles: true })); return document.hasFocus(); })()`);

(async () => {
  try {
    fx = await startBrowserFixture({ prefix: 'ruyi-steward-away-', ok, config: { newLook: false, theme: 'light', stewardProviderId: 'fake', schedulerEnabledV1: true, desktopMcp: { enabled: false, autodetect: false } }, beforeServe: seed,
      provider: ({ text, stop }) => { text(JSON.stringify({ say: 'Understood, it is stopped.', why: 'x', acts, actions: [] })); stop(); } });
    const zh = words('zh-CN'), en = words('en-US');
    await fx.setLens('steward');
    const first = await fx.waitForEval(FEED);
    ok(first && first.text.includes(zh['stewardShell.chat.greeting']) && first.reports === 1, 'A1 the report stands under the greeting');
    ok(first.text.includes('做了 12 轮') && NAMES.every(name => first.threads.includes(name)), 'A2 thread by thread, with the name and the number of rounds: ' + JSON.stringify(first.threads));
    ok(/用了 183K/.test(first.text) && first.text.indexOf('用了') < first.text.indexOf(zh['stewardShell.away.threads']) && !/[¥$]|花了/.test(first.text), 'A3 how many tokens the steward used while nobody was here stands above everything else, and no amount of money');
    // "Today" begins at midnight: in the first hours of a day a part of what was used since they left (one, eight and nine hours later, see seed) is of yesterday.
    const midnight = new Date().setHours(0, 0, 0, 0), today = [1, 8, 9.2].filter(h => left + h * HOUR >= midnight).length;
    ok(first.spent === (today ? zh['stewardShell.away.today'].replace('{{today}}', ['60.9K', '122K', '183K'][today - 1]) : ''), `A4 what it used today stands at the head of the page as well (${first.spent}; ${today})`);
    ok(first.text.includes(zh['stewardShell.retry.down']) && first.text.includes(zh['stewardShell.away.still.asleep']) && first.text.includes(zh['stewardShell.away.still.closed']), 'A5 from when to when it stood still, and why');
    ok(first.text.includes('半小时巡检：错过 2 次、没做成 1 次'), 'A6 the scheduled task that did not run');
    ok(!/\[stewardShell|\{\{|undefined|NaN|sess_/.test(first.text), 'A7 no gaps in the sentences and no numbers of threads');
    ok(first.earlier === zh['stewardShell.away.earlier'] && !first.text.includes('昨天说的'), 'A8 earlier talk is offered and not shown');
    await shot('zh-1280');
    await fx.resize(375, 812); await fx.reload(); const narrow = await fx.waitForEval(FEED); await sleep(600);
    ok(narrow && narrow.wide <= 1 && await fx.evaluate(`document.documentElement.scrollWidth <= 376`), `A9 nothing is cut off at 375 (${narrow && narrow.wide})`);
    ok((await fx.evaluate(FEED)).top >= 0, 'A10 a report that is longer than the page is shown from its beginning');
    await shot('zh-375');

    // The page keeps the last language it showed and starts in it, and lines that are drawn are not drawn again: so it is told here too, not by the settings alone.
    await fx.request('POST', '/api/config', { locale: 'en-US' }); await fx.evaluate(`localStorage.setItem('wcw.locale', 'en-US'), true`); await fx.resize(1280, 900); await fx.reload();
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

    // The page opens while its window has no focus. The person types a sentence to the steward, writes to a thread and presses a button, then loads the page again.
    await fx.cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: `window.__focus = sessionStorage.focus === '1'; document.hasFocus = () => window.__focus;` });
    ok(await fx.restart(back), 'F0 the server is back'); await fx.waitForEval(`fetch('/health').then(r => r.ok)`);
    await fx.reload(); await fx.waitForEval(FEED);
    await fx.evaluate(`(() => { window.__focus = true; sessionStorage.focus = '1'; const box = document.getElementById('stewardComposerInput'); box.focus(); box.value = 'Stop the monthly report'; box.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
    await fx.enter();
    const spoke = await fx.waitForEval(`(() => { const now = ${FEED}; return now && now.text.includes('Understood, it is stopped.') ? now : null; })()`, 200);
    ok(spoke && spoke.reports === 1, 'F1 they are answered');
    await move(); await sleep(1200);
    const still = await fx.evaluate(FEED);
    ok(still.reports === 1 && still.text.indexOf('While you were away') < still.text.indexOf('Stop the monthly report'), 'F2 a minute later the report still stands once, above what they said'); await shot('en-1280-spoken');
    await fx.reload(); await fx.waitForEval(FEED); await sleep(800);
    const loaded = await fx.evaluate(FEED);
    ok(loaded.own.includes('Stop the monthly report') && loaded.text.includes('Understood, it is stopped.') && loaded.reports === 1, 'F3 after a reload the sentence and its answer are there, and the report once: ' + JSON.stringify(loaded.own));

    const button = (tool, args) => fx.request('POST', '/api/steward/act', { act: { kind: 'tool', tool, args } }), here = async () => Date.parse((await fx.request('GET', '/api/steward/state')).json.visit.lastActivityAt);
    const before = await here(); await sleep(30);
    ok((await fx.request('POST', '/api/steward/act', { checkAttempt: true, attemptId: 'attempt_0001' })).json.ok && await here() === before, 'G0 a receipt that the page asks for by itself is nobody');
    ok((await button('steward_thread_rename', { sessionId: ids[NAMES[1]], title: 'My own name' })).json.executed === true && await here() > before, 'G1 a button counts as being here');
    const halfPast = (new Date().getMinutes() + 30) % 60;     // half an hour from now, whatever the time is
    const task = (await fx.request('POST', '/api/scheduler/tasks', { title: 'Look every hour', schedule: { kind: 'cron', expr: halfPast + ' * * * *' }, payload: { kind: 'reminder', text: 'x' } })).json.task;
    // Ruyi is closed for three hours, starts, and is asked at once.
    ok(await fx.restart(async () => {
      await back();
      const file = path.join(fx.home, 'scheduler', 'tasks-v1.json'), table = JSON.parse(fs.readFileSync(file, 'utf8')), state = table.tasks.find(one => one.id === task.id).state;
      state.nextFireAt = iso(Date.parse(state.nextFireAt) - 3 * HOUR); fs.writeFileSync(file, JSON.stringify(table));
      const log = path.join(fx.home, 'steward', 'decisions-v1.ndjson'), lately = iso(Date.now() - MIN); fs.writeFileSync(log, fs.readFileSync(log, 'utf8').trim().split('\n').map(JSON.parse).map(row => JSON.stringify(row.at > lately ? { ...row, at: iso(Date.now() - HOUR) } : row)).join('\n') + '\n');
    }), 'G2 the server is back');
    const night = async () => { const { away } = (await fx.request('POST', '/api/steward/visit', {})).json; return JSON.stringify([away.did.map(row => row.tool), away.tasks.map(row => [row.title, row.counts])]); };
    const expected = JSON.stringify([[], [['Look every hour', { missed: 2 }]]]), atOnce = await night(); await sleep(2500);
    ok(atOnce === expected, 'G3 what the person did is not told as the work of the steward; three times were missed, one was made up for: ' + atOnce);
    ok(await night() === expected, 'G4 the same after the scheduler has written it down');

    // What the person does first stays on the page. H: the first visit takes a while and they write to a thread meanwhile. I: the talk is kept for one
    // visit only, they come back to a page that was open all the time, press a button first and then write to a thread.
    const thread = async sentence => {
      await fx.evaluate(`document.getElementById('stewardTarget').click(), true`);
      if (!await fx.waitForEval(`(() => { const one = [...document.querySelectorAll('#stewardTargetPicker .steward-target-option')].find(node => node.textContent.includes(${JSON.stringify(NAMES[2])})); if (one) one.click(); return one ? 1 : null; })()`, 100)) throw new Error('the thread is not offered');
      await fx.evaluate(`(() => { const box = document.getElementById('stewardComposerInput'); box.focus(); box.value = ${JSON.stringify(sentence)}; box.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`); await fx.enter();
    };
    const page = `(() => { const feed = document.getElementById('stewardFeed'), rows = [...feed.children].map(row => row.innerText); return { rows, reports: feed.querySelectorAll('.steward-away').length, wide: feed.scrollWidth - feed.clientWidth }; })()`;
    const at = (now, sentence) => now.rows.findIndex(row => row.includes(sentence)), times = (now, sentence) => now.rows.filter(row => row.includes(sentence)).length, handed = en['stewardShell.chat.handedOff'].split('{{')[0];
    const waits = await fx.cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: `(() => { const real = window.fetch; let first = true; window.fetch = async (url, options) => { const mine = first && String(url).includes('/api/steward/visit'); if (mine) first = false; const answer = await real(url, options); if (mine) await new Promise(resolve => { window.__answer = resolve; }); return answer; }; })()` });
    await fx.reload(); await fx.waitForEval(`window.__answer && document.getElementById('stewardTarget') ? 1 : null`);
    await thread('Check the third offer, too'); await fx.waitForEval(`(${page}).rows.some(row => row.includes(${JSON.stringify(handed)})) ? 1 : null`, 200);
    await fx.evaluate('window.__answer(), true'); await fx.waitForEval(FEED); await move(); await sleep(1200);
    const slow = await fx.evaluate(page);
    ok(slow.reports === 1 && times(slow, 'Check the third offer, too') === 1 && at(slow, 'While you were away') < at(slow, 'Check the third offer, too') && slow.rows.some(row => row.includes(handed)), 'H1 the report comes late: it stands above what they wrote to the thread meanwhile: ' + JSON.stringify(slow.rows));
    await shot('en-1280-late'); await fx.cdp.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: waits.identifier });

    await fx.request('POST', '/api/config', { stewardConversationRetention: 'visit' }); acts = [{ kind: 'tool', tool: 'steward_thread_rename', label: 'Rename it', args: { sessionId: ids[NAMES[1]], title: 'Offers' } }];
    // The page is opened in the evening, three hours ago by its own clock.
    const evening = await fx.cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: `window.__realNow = Date.now.bind(Date); window.__shift = -3 * ${HOUR}; Date.now = () => window.__realNow() + window.__shift;` });
    await fx.reload(); await fx.waitForEval(FEED); await fx.cdp.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: evening.identifier });
    await fx.evaluate(`(() => { const box = document.getElementById('stewardComposerInput'); box.focus(); box.value = 'The name is too long'; box.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`); await fx.enter();
    const offer = `[...document.querySelectorAll('#stewardFeed .steward-act')].find(one => one.textContent === 'Rename it')`; await fx.waitForEval(`${offer} ? 1 : null`, 200); acts = [];
    ok(await fx.restart(back), 'I0 the server is back'); await fx.waitForEval(`fetch('/health').then(r => r.ok)`); await sleep(1000);
    await fx.evaluate('window.__shift = 0, true');
    await fx.evaluate(`${offer}.click(), true`); await fx.waitForEval(`document.querySelector('#stewardFeed .steward-receipt:not([data-receipt])') ? 1 : null`, 200);
    await thread('Ask for a discount'); await fx.waitForEval(`(${page}).rows.some(row => row.includes(${JSON.stringify(handed)})) ? 1 : null`, 200);
    // The key that sent the sentence may have told the steward already, and move() then says nothing more. The report of three hours is on the page since
    // before: what shows that the answer has come is that the evening's sentence is gone. On a busy computer that takes some seconds.
    await move(); await fx.waitForEval(`(${page}).rows.some(row => row.includes('The name is too long')) ? null : 1`, 200); await sleep(800);
    const now = await fx.evaluate(page), stands = ['Ask for a discount', handed, en['stewardShell.chat.actDone'].split('{{')[0]];
    ok(now.reports === 1 && at(now, 'While you were away') === 0 && stands.every(sentence => at(now, sentence) > 0), 'I1 the talk of the evening goes into the archive; the sentence to the thread, its line and the receipt of the button stay under the report: ' + JSON.stringify(now.rows));
    ok(times(now, 'The name is too long') === 0 && now.wide <= 1, 'I2 what was said in the evening is not on the page any more');
    ok(await fx.evaluate(`[...document.querySelectorAll('#stewardFeed .steward-msg-ruyi')].at(-1).contains(document.getElementById('stewardAvatar'))`), 'I3 the steward stands beside the last thing it said');
    await shot('en-1280-return'); await fx.resize(375, 812); await sleep(500); ok((await fx.evaluate(page)).wide <= 1, 'I4 nothing is cut off at 375'); await shot('en-375-return');
    ok(fx.exceptions.length === 0, 'E1 no uncaught exceptions: ' + fx.exceptions.join(' | '));
  } catch (error) { run.fail(error.stack || error); }
  finally { if (fx) await fx.close(); run.done(); }
})();
