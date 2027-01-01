#!/usr/bin/env node
'use strict';
require('./lib/self-isolate-home.js');
// 4.0 in a real browser: how far a thread is, as one short thing in its head and one list below it (public/js/progress-list.js), instead of two strips above the talk.
// The model is played by the test, step by step: what it plans (todo_write), what it has reached (mission_update), a question, its answer.
//   A the list: pressed open, shut with the cross, Esc, a press outside or the word again; milestones, and the steps under the one in work
//   B while it runs: open or shut it follows; also after a reload, in a second window, and not for another thread
//   C stopped from the list; all done: the word goes by itself, the list stays under 过程
//   D waiting for the person is seen without opening anything: a question, a pause and why; in a narrow window also when there is no list
//   L a long list: it opens at the step in work, the keyboard moves it, a step without words has a number; typing in the box does not hold it up
//   E the page of today keeps both strips as they were, and the new look has none
//   F 1920 to 375 pixels, day and night, both languages
// RUYI_SHOT_DIR=<folder>: pictures of it.
const fs = require('fs'), path = require('path');
const { startBrowserFixture, CdpClient, request, sleep } = require('./lib/browser-fixture');
const { createRunner } = require('./lib/harness');
const { noFollow } = require('./lib/no-follow');
const { contrast } = require('./lib/css-colour');
const { en, zh } = require('./lib/next-look-page');

const t = createRunner('PROGRESS LIST BROWSER'), { ok } = t;
const q = JSON.stringify, TASK = '逐笔核对三季度回款', PLAIN = '整理客户名单', PAY = '提成计算表', FREE = '三百家客户回访';
const GOALS = ['流水和订单都读进来', '120 笔回款逐笔对上', '对不上的写明原因', '一页小结，放进 sales'], STEPS = ['按订单号匹配', '金额差一分以内算对上', '匹配剩下的 36 笔', '对不上的列成表'];
const todos = (...states) => ({ todo: STEPS.map((text, i) => ({ text, status: states[i] || 'pending' })) }), reach = (...ids) => ({ goal: ids.map(id => ({ id, status: 'done' })) });

// What the model of a thread does next comes from here. Whatever else asks the service (a name, notes) gets one word.
function feed() { const told = [], waits = []; return { say: (...steps) => steps.forEach(step => (waits.length ? waits.shift()(step) : told.push(step))), next: () => (told.length ? Promise.resolve(told.shift()) : new Promise(go => waits.push(go))) }; }
const models = { [TASK]: feed(), [PLAIN]: feed(), [PAY]: feed(), [FREE]: feed() }; let calls = 0;
async function provider(ctx) {
  const key = ctx.body.tools?.length && Object.keys(models).find(one => q(ctx.messages.filter(m => m.role === 'user').map(m => m.content)).includes(one));
  if (!key) { ctx.text('好。'); return ctx.stop(); }
  const step = await models[key].next(), id = 'call_' + (calls += 1);
  if (step.todo) return ctx.toolCall('todo_write', { items: step.todo }, id);
  if (step.goal) return ctx.toolCall('mission_update', { milestones: step.goal }, id);
  if (step.ask) return ctx.toolCall('request_user_input', { questions: [{ id: 'q', header: '流水', question: step.ask, answerMode: 'single', options: [{ id: 'a', label: '按付款日期' }, { id: 'b', label: '按到账日期' }] }] }, id);
  ctx.text(step.text); ctx.stop();
}
// The list as one reads it: "+" done, ">" in work, "!" blocked, "-" open; the steps of a milestone in brackets.
const READ = `(host => { const SIGN = { 'is-done': '+', 'is-now': '>', 'is-blocked': '!', 'is-open': '-' }, lines = list => [...list.children].map(li => { const inner = li.querySelector(':scope > ol'); return SIGN[li.className] + li.querySelector('.look-goal-text').firstChild.textContent + (inner ? '(' + lines(inner) + ')' : ''); }).join(' '); return host ? lines(host) : ''; })`;

(async () => {
  let fx = null, two = null; const began = Date.now();
  try {
    const ids = {};
    fx = await startBrowserFixture({ ok, prefix: 'ruyi-progress-', width: 1440, height: 900, provider, config: { theme: 'light', uiMode: undefined, newLook: true, questionTimeoutMs: 120000 }, prepare: async f => {
      for (const title of [TASK, PLAIN, PAY, FREE]) { const cwd = path.join(f.work, title); fs.mkdirSync(cwd, { recursive: true }); ids[title] = (await f.request('POST', '/api/sessions', { title, cwd }))?.json?.session?.id; }   // a folder each: what one does is not told to the others
      await f.request('POST', '/api/mission', { sessionId: ids[TASK], action: 'start', mission: { goal: TASK, autoMode: 'until-done', budget: { maxAutoTurns: 20 }, milestones: GOALS.map((desc, i) => ({ id: 'm' + (i + 1), desc })) } });
    } });
    const on = (body, view = fx) => view.evaluate(`(() => { const $ = id => document.getElementById(id); ${body} })()`);
    const until = async (body, view = fx, tries = 200) => { for (let i = 0; i < tries; i++) { const got = await on(body, view); if (got) return got; await sleep(50); } return null; };
    const show = async (title, view = fx) => { await until(`return Boolean(document.querySelector('#railList li[data-session-id="${ids[title]}"] .steward-board-thread-title'))`, view); await on(`document.querySelector('#railList li[data-session-id="${ids[title]}"] .steward-board-thread-title').click(); return 1`, view); return until(`return window.state.currentSession?.id === '${ids[title]}'`, view); };
    const word = (view = fx) => on(`const node = $('lookProgressBtn'); return node?.checkVisibility() ? node.innerText.replace(/\\s+/g, ' ').trim() : ''`, view);
    const list = (view = fx) => on(`return ${READ}(document.querySelector('.popover .look-goals-list'))`, view), opened = () => on(`return Boolean(document.querySelector('.popover .look-goals'))`);
    const press = async selector => { const at = await on(`const r = document.querySelector(${q(selector)}).getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]`); await hit(...at); };
    const hit = async (x, y) => { for (const type of ['mousePressed', 'mouseReleased']) await fx.cdp.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 }); await sleep(60); };
    const say = async text => { await on(`const box = $('promptInput'); box.value = ${q(text)}; box.dispatchEvent(new Event('input', { bubbles: true })); $('sendBtn').click(); return 1`); };
    const dir = process.env.RUYI_SHOT_DIR, shot = async name => { if (dir) { fs.mkdirSync(dir, { recursive: true }); await sleep(250); let png = null; for (let i = 0; i < 4 && !png; i++) png = await fx.screenshot().catch(() => sleep(500)); if (png) fs.writeFileSync(path.join(dir, name + '.png'), png); } };
    // One state by day and night, in three widths; with the list open as well, if it is open now.
    const shots = async (name, open = false) => {
      if (!dir) return;
      if (open) await fx.escape();
      for (const theme of ['light', 'dark']) for (const width of [1440, 1100, 375]) {
        await on(`document.documentElement.dataset.theme = '${theme}'; return 1`); await fx.resize(width, width > 400 ? 900 : 740); await shot(`${name}-${width}-${theme}`);
        if (open) { await press('#lookProgressBtn'); await shot(`${name}-open-${width}-${theme}`); await fx.escape(); }
      }
      await on(`document.documentElement.dataset.theme = 'light'; return 1`); await fx.resize(1440, 900); if (open) await press('#lookProgressBtn');
    };
    const saved = async title => (await fx.request('GET', '/api/sessions/' + ids[title])).json.session;

    /* ═════ A the list ═════ */
    await fx.setLens('classic'); await show(TASK);
    ok(await until(`return $('lookProgressBtn').checkVisibility()`) && (await word()).endsWith('0/4'), `A1 before the first round: how many milestones there are (${await word()})`);
    await say(TASK); models[TASK].say(todos('in_progress'), { goal: [{ id: 'm1', status: 'done' }] }, todos('done', 'done', 'in_progress'));
    ok(await until(`return $('lookProgressBtn').textContent.includes('1/4') && window.state.currentSession.todos?.[2]?.status === 'in_progress'`, fx, 800), 'A2 the model has planned and reached something: 1/4');
    ok(await until(`return $('lookProgressBtn').innerText.replace(/\\s+/g, ' ').trim() === '运行 · 1/4'`), `A3 one short thing beside the name (${await word()})`);
    ok(await on(`const head = $('threadHead').getBoundingClientRect(), talk = $('messages').getBoundingClientRect(); return !$('missionBar').checkVisibility() && !$('stepBar').checkVisibility() && talk.top === head.bottom`), 'A4 no strip stands above the talk');
    await press('#lookProgressBtn');
    const LIST = `+${GOALS[0]} >${GOALS[1]}(+${STEPS[0]} +${STEPS[1]} >${STEPS[2]} -${STEPS[3]}) -${GOALS[2]} -${GOALS[3]}`;
    ok(await list() === LIST, `A5 pressed: the milestones, and the steps under the one in work (${await list()})`);
    const looks = await on(`const pop = document.querySelector('.popover'), r = pop.getBoundingClientRect(), b = $('lookProgressBtn').getBoundingClientRect(); return { role: pop.getAttribute('role'), name: $(pop.getAttribute('aria-labelledby')).textContent, open: $('lookProgressBtn').getAttribute('aria-expanded'), focus: document.activeElement.className, wide: Math.round(r.width), left: Math.round(r.left - b.left), below: Math.round(r.top - b.bottom), marks: [...pop.querySelectorAll('.rail-mark')].map(node => node.dataset.mark).join(), now: [...pop.querySelectorAll('[aria-current="step"]')].length, foot: pop.querySelector('.look-goals-foot').innerText.replace(/\\s+/g, ' ').trim(), old: pop.querySelector('.look-goals-head small').textContent }`);
    ok(looks.role === 'dialog' && looks.name === '进度 1/4' && looks.open === 'true' && looks.focus.includes('look-goals-shut') && looks.wide === 380 && looks.left === 0 && looks.below === 6 && looks.marks === 'done,run,done,done,run,,,' && looks.now === 2, `A6 a window with a name under the word, the keyboard in it, ticks and what turns (${q(looks)})`);
    ok(looks.foot === '自动往下做，最多 20 轮 停下' && looks.old === '', `A7 that it goes on by itself, and the way to stop it, stand in it; what is new has no time (${looks.foot})`);
    await shots('milestones-and-steps', true);
    const shutBy = {};
    await press('.popover .look-goal'); shutBy.inside = await opened();
    await press('.look-goals-shut'); shutBy.cross = !await opened() && await on(`return document.activeElement.id === 'lookProgressBtn' && document.activeElement.getAttribute('aria-expanded') === 'false'`);
    await press('#lookProgressBtn'); await press('#lookProgressBtn'); shutBy.again = !await opened();
    await press('#lookProgressBtn'); await fx.escape(); shutBy.escape = !await opened() && await on(`return document.activeElement.id === 'lookProgressBtn'`);
    await fx.enter(); const keys = await opened(); await hit(900, 640); shutBy.outside = keys && !await opened();
    ok(Object.values(shutBy).every(Boolean), `A8 a press in it leaves it open; the cross, the word again, Esc and a press outside shut it, Enter opens it (${q(shutBy)})`);
    ok(await on(`return window.state.streaming === true`), 'A9 and none of that has stopped the work');

    /* ═════ B while it runs ═════ */
    await press('#lookProgressBtn'); models[TASK].say(todos('done', 'done', 'done', 'in_progress'));
    ok(await until(`return ${READ}(document.querySelector('.popover .look-goals-list')).includes('>${STEPS[3]}')`) && await on(`return document.activeElement.className.includes('look-goals-shut')`), 'B1 an open list follows, and the keyboard stays where it was');
    models[TASK].say(reach('m2'));
    ok(await until(`return $('lookGoalsTitle').textContent === '进度 2/4' && $('lookProgressBtn').textContent.includes('2/4')`) && await list() === `+${GOALS[0]} +${GOALS[1]} >${GOALS[2]}(+${STEPS[0]} +${STEPS[1]} +${STEPS[2]} >${STEPS[3]}) -${GOALS[3]}`, `B2 a milestone is reached with a step still open: that step belongs to the next one (${await list()})`);
    ok(await until(`const said = document.querySelector('.look-goals-said[role="status"]'); return said.textContent === '进度 2/4 · ${GOALS[2]}' && said.getBoundingClientRect().width <= 1`), 'B3 who cannot see it is told once');
    models[TASK].say(todos('done', 'done', 'done', 'done'), reach('m3'));
    ok(await until(`return ${READ}(document.querySelector('.popover .look-goals-list')) === ${q(`+${GOALS[0]} +${GOALS[1]}(${STEPS.map(one => '+' + one).join(' ')}) +${GOALS[2]} >${GOALS[3]}`)}`), `B4 steps that are all done stay with the milestone they were for (${await list()})`);
    ok((await saved(TASK)).todosFor === 'm2' && Date.parse((await saved(TASK)).todosAt) >= began, 'B5 which one that was, and when, is stored with the thread');
    await fx.escape(); await show(PLAIN); ok(await word() === '', 'B6 another thread without a plan: nothing');
    await show(TASK); ok(await until(`return $('lookProgressBtn').textContent.includes('3/4')`), 'B7 back again: as it is now'); await sleep(700);
    ok(await on(`return document.querySelector('.look-goals-said[role="status"]').textContent === ''`), 'B7b and nothing is told aloud for that');
    await fx.reload(); await show(TASK); ok(await until(`return $('lookProgressBtn').checkVisibility() && $('lookProgressBtn').textContent.includes('3/4')`), 'B8 after a reload, too');
    const { targetId } = await fx.cdp.send('Target.createTarget', { url: `http://127.0.0.1:${fx.appPort}/`, newWindow: true });
    two = new CdpClient((await request(fx.debugPort, 'GET', '/json/list')).json.find(one => one.id === targetId).webSocketDebuggerUrl); await two.connect(); await two.send('Runtime.enable'); await two.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
    await until(`return Boolean(window.state?.config && document.querySelector('#railList li.steward-board-thread'))`, two); await show(TASK, two);
    ok(await until(`return $('lookProgressBtn').checkVisibility() && $('lookProgressBtn').textContent.includes('3/4')`, two), `B9 a second window shows the same (${await word(two)})`);
    await on(`$('lookProgressBtn').click(); return 1`, two); models[TASK].say({ todo: [{ text: '写小结', status: 'in_progress' }] });
    ok(await until(`return ${READ}(document.querySelector('.popover .look-goals-list')).endsWith('>${GOALS[3]}(>写小结)')`, two) && await until(`return window.state.currentSession.todos[0].text === '写小结'`), `B10 and follows the same work (${await list(two)})`);
    // Every answer about this thread, in the order in which they come, from the first moment of the page on: which one brings the new step first?
    await two.send('Page.enable'); await noFollow(two);
    await two.send('Page.addScriptToEvaluateOnNewDocument', { source: `{ window.asked = []; const real = window.fetch, link = new Promise(open => { window.openLink = open; }); window.fetch = async (input, init) => { const url = String(input?.url || input); const events = url.includes('/api/events/stream'); if (events && window.linked?.includes('${ids[PAY]}') && url.includes('${ids[TASK]}')) { window.held = true; await link; const headers = new Headers(init.headers); headers.delete('last-event-id'); init = { ...init, headers }; } const got = await real.call(window, input, init); if (events) window.linked = url; if (/\\/api\\/sessions\\/${ids[TASK]}(\\?|$)/.test(url)) { const row = [url.split('?')[1] || 'all', null]; window.asked.push(row); got.clone().text().then(text => { row.push(text.includes('"view":"live"')); return text.includes('"text":"放进 sales"'); }, () => false).then(has => { row[1] = has; }); } return got; }; }` });
    await two.send('Page.reload'); await sleep(500); await until(`return Boolean(window.state?.config && document.querySelector('#railList li.steward-board-thread'))`, two);
    await show(PAY, two); await until(`return window.linked?.includes('${ids[PAY]}')`, two); await show(TASK, two); await until(`return $('lookProgressBtn').checkVisibility()`, two);   // from a connection that stands to one that does not yet; no numbered event was heard, so none is told again
    await on(`$('lookProgressBtn').click(); return 1`, two); const between = await until(`return window.held`, two);
    models[TASK].say({ todo: [{ text: '写小结', status: 'done' }, { text: '放进 sales', status: 'in_progress' }] });
    const said = await until(`return window.state.currentSession.todos[1]?.text === '放进 sales'`); await sleep(700);   // said between two connections: nobody tells this page
    ok(between && said && (await list(two)).endsWith('(>写小结)') && !(await on(`return window.asked`, two)).some(([, has]) => has), `B10b until the new connection stands it has the old step (${await list(two)})`); await on(`window.openLink(); return 1`, two);
    ok(await until(`return ${READ}(document.querySelector('.popover .look-goals-list')).endsWith('>${GOALS[3]}(+写小结 >放进 sales)')`, two, 400), `B11 also when it cannot follow word for word and only asks now and then (${await list(two)})`);
    await until(`return window.asked.some(([, has]) => has) && window.asked.every(([, has]) => has !== null)`, two);   // the list can be painted before the copy here is read
    const asked = await on(`return window.asked`, two), first = asked.find(([, has]) => has); ok(first?.[0] === 'view=live' && first[2], `B12 from the snapshot of the turn, not by reading the whole thread (${q(asked.slice(-6))})`);

    /* ═════ C stopped; all done ═════ */
    await press('#lookProgressBtn'); await press('#lookProgressStop');
    ok(await until(`return !window.state.streaming && window.state.currentSession.mission.result?.status === 'stopped'`) && await on(`return $('lookProgressBtn').checkVisibility() && document.activeElement.className.includes('look-goals-shut') && !document.querySelector('.popover .look-goals-foot').checkVisibility()`), `C1 stopped from the list: it says no more that it goes on, and stays open until it is shut`);
    await fx.escape(); ok(await word() === '' && await on(`return document.activeElement.id === 'threadNameBtn' && $('lookFolderBtn').checkVisibility()`), 'C2 the person has ended it: the word goes, the keyboard goes to the name');
    ok(await until(`return window.state.currentSession.mission.result?.status === 'stopped'`, two), 'C2b the other window hears of it');
    await two.send('Page.close').catch(() => {}); two.close(); two = null;
    await on(`$('lookProcessBtn').click(); return 1`); await sleep(200);
    const fold = () => on(`const fold = document.querySelector('.tool-pane .look-goals-fold'); return { seen: fold.checkVisibility(), open: fold.open, title: fold.querySelector('summary b').textContent, list: ${READ}(fold.querySelector('ol')), first: fold === fold.parentNode.firstElementChild }`);
    const course = await fold(); await press('.look-goals-fold > summary');
    ok(course.seen && !course.open && course.first && course.title === '进度 3/4' && course.list === `+${GOALS[0]} +${GOALS[1]} +${GOALS[2]} >${GOALS[3]}(+写小结 >放进 sales)` && (await fold()).open, `C3 under 过程 the list can still be read, folded until somebody wants it (${q(course)})`);
    await shots('stopped-under-process'); await on(`$('lookShutBtn').click(); return 1`);

    await show(PLAIN); await say(PLAIN); const names = ['读名单', '去掉重复的', '存成表'], plan = (...states) => ({ todo: names.map((text, i) => ({ text, status: states[i] || 'pending' })) });
    models[PLAIN].say(plan('done', 'in_progress'));
    ok(await until(`return $('lookProgressBtn').textContent.includes('1/3')`), `C4 a thread without milestones: its steps are the list (${await word()})`);
    await press('#lookProgressBtn'); ok(await list() === `+${names[0]} >${names[1]} -${names[2]}` && await on(`return !document.querySelector('.popover .look-goals-foot').checkVisibility()`), `C5 and nothing of going on by itself (${await list()})`);
    await shots('only-steps', true);
    models[PLAIN].say(plan('done', 'done', 'done'));
    ok(await until(`return $('lookGoalsTitle').textContent === '进度 3/3'`) && await on(`return $('lookProgressBtn').checkVisibility()`), 'C6 all done while one reads it: it is not taken away'); await fx.escape();
    ok(await word() === '' && await on(`return document.querySelector('.look-here > .look-state') !== null`), 'C7 shut, the word has gone; what the thread is at stays');
    models[PLAIN].say({ text: '名单整理好了。' }); await until(`return !window.state.streaming`); await sleep(300); await shots('done');
    await say('再' + PLAIN); models[PLAIN].say(plan('done', 'in_progress'), { text: '今天先到这里。' });
    ok(await until(`return !window.state.streaming && $('lookProgressBtn').innerText.trim() === '1/3'`) !== null, `C8 new steps, and the round ends before they are done: the word is there again, and does not say 做完了 (${await word()})`);
    await press('#lookProgressBtn'); ok(await on(`const marks = [...document.querySelectorAll('.popover .rail-mark')].map(node => node.dataset.mark); return marks.join() === 'done,,' && document.querySelector('.popover .is-now') !== null`), 'C9 nothing turns when nobody works; one sees where it has stopped'); await fx.escape();
    await press('#lookProgressBtn');   // said again at each look: the page may still be reading the thread anew after the round, with the true time
    ok(await until(`window.state.currentSession.todosAt = new Date(Date.now() - 3 * 86400000).toISOString(); window.dispatchEvent(new Event('i18n:change')); return document.querySelector('.popover .look-goals-head small').textContent === '3 天前更新'`, fx, 60), 'C10 an old list says when it was changed last'); await shots('old', true); await fx.escape();

    /* ═════ D waiting for the person ═════ */
    await fx.request('POST', '/api/mission', { sessionId: ids[PAY], action: 'start', mission: { goal: '提成', autoMode: 'until-done', budget: { maxAutoTurns: 1 }, milestones: [{ id: 'a', desc: '读表', status: 'done' }, { id: 'b', desc: '算提成' }, { id: 'c', desc: '核对' }] } });
    await show(PAY); await say(PAY); models[PAY].say(todos('in_progress'), { ask: '按哪个日期算？' });
    ok(await until(`return $('lookProgressBtn').innerText.startsWith('等你') && $('lookProgressBtn').textContent.includes('1/3')`), `D1 a question: that it waits stands in the head, with nothing opened (${await word()})`);
    ok((await word()).split('等你').length === 2 && await on(`return [...document.querySelectorAll('#messages button, .look-above button')].some(node => node.checkVisibility() && node.innerText.includes('按付款日期'))`), 'D2 it says so once, and the question itself is in sight');
    await press('#lookProgressBtn'); ok(await on(`return ![...document.querySelectorAll('.popover .rail-mark')].some(node => node.dataset.mark === 'run')`), 'D3 nothing turns in the list while it waits'); await shots('waiting', true); await fx.escape();
    await fx.resize(375, 740); ok((await word()) === '等你 · 1/3' && await on(`return $('threadHead').getBoundingClientRect().bottom === 48 && $('lookProgressBtn').getBoundingClientRect().bottom <= 48`), `D3b on a narrow window, too, within the one line of the head (${await word()})`); await fx.resize(1440, 900);
    await press('#lookProgressBtn'); const there = await opened(); await show(PLAIN); ok(there && !await opened() && await until(`return $('lookProgressBtn').textContent.includes('1/3')`), 'D3c an open list goes when another thread is opened, which has one of its own'); await show(PAY); await until(`return Boolean(document.querySelector('.look-choice')?.checkVisibility())`);
    await sleep(700); await press('.look-choice');   // a question that has just come takes no press yet
    models[PAY].say({ text: '第一轮。' }, { text: '第二轮。' });
    ok(await until(`return !window.state.streaming && window.state.currentSession.mission.autoMode === 'supervised'`, fx, 400) && await until(`return $('lookProgressBtn').innerText.replace(/\\s+/g, ' ').trim() === '等你 · 1/3'`), `D4 the rounds are used up: the head says that it waits (${await word()})`);
    await press('#lookProgressBtn'); ok(await on(`const foot = document.querySelector('.popover .look-goals-foot'); return foot.innerText.trim() === ${q(zh['mission.paused.budget'].replace('{{done}}', 1).replace('{{max}}', 1))} && foot.querySelector('button').checkVisibility() === false`), 'D5 and the list says why'); await shots('paused', true); await fx.escape();

    /* waiting, and no list to open: in a narrow window too */
    const alone = () => on(`const state = document.querySelector('.look-here > .look-state'), head = $('threadHead').getBoundingClientRect(), r = state.getBoundingClientRect(); return { says: state.checkVisibility() && state.textContent.startsWith('等你'), folder: $('lookFolderBtn').checkVisibility(), branch: (one => { const was = one.hidden; one.hidden = false; const seen = one.checkVisibility(); one.hidden = was; return seen; })($('lookBranch')), word: $('lookProgressBtn').checkVisibility(), in: r.width > 0 && r.left >= 0 && r.right <= innerWidth && r.bottom <= head.bottom && head.bottom === 48 }`), ALONE = q({ says: true, folder: false, branch: false, word: false, in: true });
    const reply = async () => { await until(`return Boolean(document.querySelector('.look-choice'))`); await sleep(700); await press('.look-choice'); };
    await show(FREE); await say(FREE); models[FREE].say({ ask: '先回访哪一组？' }); await until(`return Boolean(document.querySelector('.look-choice'))`); await fx.resize(375, 740);
    ok(await until(`return document.querySelector('.look-here > .look-state').checkVisibility()`) && q(await alone()) === ALONE, `D6 375 wide, a question and no plan: 等你 stands in the head, the folder and its branch do not (${q(await alone())})`); await shot('waiting-without-list-375');
    await fx.resize(1440, 900); await reply(); models[FREE].say({ todo: [{ text: '分组', status: 'done' }] }, { ask: '现在就打吗？' }); await until(`return window.state.currentSession.todos?.length === 1 && Boolean(document.querySelector('.look-choice'))`); await fx.resize(375, 740);
    ok(await until(`return document.querySelector('.look-here > .look-state').checkVisibility()`) && q(await alone()) === ALONE, `D7 and when all steps of the plan are ticked (${q(await alone())})`);
    await fx.resize(1440, 900); await reply(); await until(`return !document.querySelector('.look-choice')`); await fx.resize(375, 740);
    ok(await until(`return !document.querySelector('.look-here').checkVisibility()`, fx, 80), 'D8 answered: the narrow head is as it was'); await fx.resize(1440, 900);

    /* ═════ L a long list ═════ */
    await fx.request('POST', '/api/mission', { sessionId: ids[FREE], action: 'start', mission: { goal: '回访', milestones: [{ id: 'a', desc: '打电话' }, { id: 'b', desc: '汇总' }] } }); await sleep(20);
    const many = at => ({ todo: Array.from({ length: 50 }, (_, i) => ({ text: i === 4 ? '  ' : '第 ' + (i * 6 + 1) + ' 到 ' + (i * 6 + 6) + ' 家', status: i < at ? 'done' : i === at ? 'in_progress' : 'pending' })) });
    models[FREE].say(many(30)); ok(await until(`return window.state.currentSession.todos?.length === 50 && $('lookProgressBtn').checkVisibility()`), 'L1 fifty steps under the first of two milestones');
    await on(`$('lookProgressBtn').focus(); return 1`); await fx.enter();
    const place = () => on(`const list = document.querySelector('.popover .look-goals-list'), box = list.getBoundingClientRect(), now = list.querySelector(':scope > .is-now > ol > .is-now').getBoundingClientRect(); return { off: Math.round((now.top + now.bottom) / 2 - (box.top + box.bottom) / 2), top: Math.round(list.scrollTop), long: list.scrollHeight > 2 * list.clientHeight, focus: document.activeElement === list }`);
    const opens = await place(); ok(opens.long && Math.abs(opens.off) <= 24, `L2 it opens at the step in work, in the middle (${q(opens)})`);
    ok(await on(`return document.querySelectorAll('.popover .look-goals-list ol > li')[4].querySelector('.look-goal-text').firstChild.textContent`) === '第 5 步', 'L3 a step without words is told by its number');
    const key = async (name, code) => { for (const type of ['keyDown', 'keyUp']) await fx.cdp.send('Input.dispatchKeyEvent', { type, key: name, code: name, windowsVirtualKeyCode: code }); await sleep(300); };
    await key('Tab', 9); const held = await place(); await key('ArrowDown', 40); await key('ArrowDown', 40); const down = await place(); await key('Home', 36); const home = await place();
    ok(held.focus && down.top > held.top && home.top === 0, `L4 the keyboard gets into the list and moves it (${q([held, down, home])})`); await shot('long-list'); await fx.escape();
    // Typing: the page looks at the plan when there is news, not at every key. And while it is painted again and again, who cannot see it is told in time.
    const typing = paints => on(`return import('/js/progress-list.js').then(({ paintProgress }) => { const box = $('promptInput'), said = document.querySelector('.look-goals-said[role="status"]'), s = window.state.currentSession, heard = []; let reads = 0, held = s.todos, keys = 0;
      const watch = new MutationObserver(() => heard.push(keys)); watch.observe(said, { childList: true, characterData: true, subtree: true });
      Object.defineProperty(s, 'todos', { configurable: true, enumerable: true, get() { reads += 1; return held; }, set(value) { held = value; } });
      return new Promise(done => { const tick = setInterval(() => { keys += 1; box.value += 'x'; box.dispatchEvent(new Event('input', { bubbles: true })); if (${paints}) paintProgress(); if (keys < 40 || ${paints} && !heard.length && keys < 200) return; clearInterval(tick); watch.disconnect(); delete s.todos; s.todos = held; box.value = ''; box.dispatchEvent(new Event('input', { bubbles: true })); done({ reads, heard, n: s.mission.milestones.filter(one => one.status === 'done').length }); }, 100); }); })`);
    const still = await typing(false); ok(still.reads < 30, `L5 forty keys do not go through the plan forty times (${q(still)})`);
    const busy = typing(true); await sleep(600); models[FREE].say(reach('a')); const moved = await busy;
    ok(moved.n === 1 && moved.heard.length > 0, `L6 a milestone is reached while somebody types: told while the typing and the painting go on (${q(moved)})`);
    // A list that has room has no stop for the keyboard; in a lower window it gets one, while it is open.
    models[FREE].say({ todo: many(3).todo.slice(0, 8) }); await until(`return window.state.currentSession.todos?.length === 8`); await on(`$('lookProgressBtn').focus(); return 1`); await fx.enter();
    const stop = () => on(`const list = document.querySelector('.popover .look-goals-list'); return { fits: list.scrollHeight <= list.clientHeight, tab: list.tabIndex }`), roomy = await stop(); await fx.resize(1440, 420);
    await until(`return document.querySelector('.popover .look-goals-list')?.tabIndex === 0`, fx, 20).catch(() => 0); const low = await stop();
    ok(roomy.fits && roomy.tab === -1 && !low.fits && low.tab === 0, `L7 the window gets lower: the keyboard can get into the list (${q([roomy, low])})`); await fx.escape(); await fx.resize(1440, 900);
    models[FREE].say({ text: '先这样。' }); await until(`return !window.state.streaming`); await show(PAY);

    /* ═════ E the page of today ═════ */
    const strips = () => on(`const seen = id => $(id).checkVisibility(); return { mission: seen('missionBar') && $('missionBarSummary').textContent + $('missionBarMode').textContent, goals: [...$('missionBarList').children].map(li => li.className).join(), steps: seen('stepBar') && $('stepBarSummary').textContent, stop: seen('missionStopBtn'), list: seen('stepBarList'), word: Boolean($('lookProgressBtn')), fold: Boolean(document.querySelector('.look-goals-fold')) }`);
    await on(`return import('/js/look.js').then(m => { m.applyLook(false); return 1; })`).catch(() => null); await sleep(300);
    const today = await strips();
    ok(today.mission === `提成 · 1/3· ${zh['mission.paused.budget'].replace('{{done}}', 1).replace('{{max}}', 1)}` && today.goals === 'done,pending,pending' && /^未全部完成 0\/4/.test(today.steps) && !today.stop && !today.list && !today.word && !today.fold, `E1 both strips as they were, and nothing of the new list (${q(today)})`);
    await on(`$('stepBarToggle').click(); return 1`); ok((await strips()).list, 'E2 the steps fold out there as before'); await on(`$('stepBarToggle').click(); return 1`);
    await on(`return import('/js/look.js').then(m => { m.applyLook(true); return 1; })`).catch(() => null); await sleep(300);
    ok((await word()) === '等你 · 1/3' && !(await strips()).mission, 'E3 back in the new look: the word, no strips');

    /* ═════ F widths, night, English ═════ */
    const LONG = '把华东华南华北三个大区一到九月的销售明细合并去重，写成给总经理看的两页周报，再把南京和合肥掉得最多的原因单独列出来';
    await fx.request('PATCH', '/api/sessions/' + ids[PAY], { title: LONG }); await until(`return $('sessionTitle').textContent === ${q(LONG)}`);
    for (const locale of ['zh-CN', 'en-US']) for (const theme of ['light', 'dark']) {
      await fx.evaluate(`import('/js/i18n.js').then(m => m.setLocale('${locale}')).then(() => { document.documentElement.setAttribute('data-theme', '${theme}'); return true; })`);
      for (const width of [1920, 1440, 1100, 900, 375]) {
        await fx.resize(width, width > 400 ? 900 : 740); const measure = () => on(`const box = node => node.getBoundingClientRect(), b = box($('lookProgressBtn')), n = box($('threadNameBtn')), s = [...document.querySelectorAll('.look-sides button')].find(node => node.checkVisibility()); return { seen: $('lookProgressBtn').checkVisibility(), high: b.height, name: Math.round(b.left - n.right), sides: Math.round(box(s).left - b.right), text: $('lookProgressBtn').innerText.replace(/\\s+/g, ' ').trim(), reads: n.width >= 60, line: box($('threadHead')).bottom }`), fits = one => one.seen && one.high === 32 && one.name >= 0 && one.sides >= 0 && one.reads && one.line === 48;
        let head = await measure(); for (let i = 0; i < 20 && !fits(head); i++) { await sleep(100); head = await measure(); }   // a busy computer lays out later
        await press('#lookProgressBtn');
        const pop = await on(`const r = document.querySelector('.popover').getBoundingClientRect(); const nodes = [...document.querySelectorAll('.popover :is(h4, .look-goal-text, .look-goals-foot > span, .look-goals-stop)'), $('lookProgressBtn')].filter(node => node.checkVisibility()); return { in: r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight, wide: document.documentElement.scrollWidth <= innerWidth, cross: (b => b.offsetWidth >= 32 && b.offsetHeight >= 32)(document.querySelector('.look-goals-shut')), ink: nodes.map(node => [getComputedStyle(node).color, getComputedStyle(node.closest('.popover') || document.body).backgroundColor]) }`);
        const weak = Math.min(...pop.ink.map(([ink, ground]) => contrast(ink, ground, {}, theme === 'light' ? '#fff' : '#12151c')));
        if (locale === 'zh-CN') await shot(`paused-long-name-${width}-${theme}`); await fx.escape(); delete pop.ink;
        ok(fits(head) && head.text === (locale === 'zh-CN' ? zh : en)['rail.word.wait'] + ' · 1/3' && Object.values(pop).every(Boolean) && weak >= 4.5, `F1 ${width} ${locale} ${theme}: between a long name and the words at the right, the list within the window, ${weak.toFixed(1)} : 1 (${q(head)} ${q(pop)})`);
      }
    }
    ok(fx.exceptions.length === 0, `Z no error on the page${fx.exceptions.length ? ': ' + fx.exceptions.slice(0, 3).join(' | ') : ''}`);
  } catch (error) { t.fail('fatal: ' + (error && error.stack || error)); }
  finally { if (two) two.close(); if (fx) await fx.close({ keepRoot: t.failures > 0 }); }
  t.done({ exit: true });
})();
