'use strict';
// "What we agreed" on the page of the steward (plan 170, item 6): the person says it in the talk, sees it in the list with the thread and the day,
// and takes it off again. In both languages, wide and on a telephone. When the thread stops unfinished, the line and the button under the wake say that it
// is his own sentence that holds it back (before, they sent him to the settings, where there was nothing to confirm). What he says about it later ends
// nothing by itself: the answer has a button for each entry, with the thread or his own words over it, and one press does it (of two for one entry both
// go). Under the answer stands what was noted, for which thread and until when. The rules behind it are in
// unit/steward-agreements.test.js.
//   RUYI_SHOTS=<folder>   keeps the pictures
require('./lib/self-isolate-home.js');
const fs = require('node:fs'), path = require('node:path');
const { createRunner } = require('./lib/harness');
const { startBrowserFixture, request, sleep } = require('./lib/browser-fixture');
const run = createRunner('STEWARD AGREEMENTS BROWSER'), { ok } = run, SHOTS = process.env.RUYI_SHOTS || '';
const two = value => String(value).padStart(2, '0'), day = new Date(); day.setDate(day.getDate() + 4);
const until = `${day.getFullYear()}-${two(day.getMonth() + 1)}-${two(day.getDate())}`;
const HOLD = '月报整理那条线程，周五前别动', WISH = '以后合同金额一律写含税价，别写未税价', HOLD2 = '供应商对账先别动', WISH2 = '以后报告别用红色', BACK = '供应商对账等我看完就可以动了，红色也可以用了';
const ids = {};
let fx, thread = '', handed = '', refused = null;
const reply = say => JSON.stringify({ say, why: '清单', acts: [], actions: [] });
// The played steward writes down what it is told, one tool call after the other.
function calls(messages) {
  const from = messages.findLastIndex(message => message.role === 'user'), said = String(messages[from]?.content || ''), step = messages.slice(from + 1).filter(message => message.role === 'tool').length;
  // The newest sentence first: the older ones stand in the list that the program sends along.
  const list = said.includes(BACK) ? [{ action: 'end', id: ids.hold }, { action: 'end', id: ids.hold, until }, { action: 'end', id: ids.wish }] : said.includes(HOLD2) ? [{ action: 'add', kind: 'hold', sessionId: handed, quote: HOLD2 }, { action: 'add', kind: 'wish', quote: WISH2 }]
    : said.includes(HOLD) ? [{ action: 'add', kind: 'hold', sessionId: thread, quote: HOLD, until }, { action: 'add', kind: 'wish', quote: WISH, text: '指以后做的所有报表' },
      { action: 'add', kind: 'promise', text: '三份报表都齐了以后，合成一张总表放到桌面', until: until + 'T18:00' }, { action: 'add', kind: 'open', text: '供应商还没回信，明天再看一次' }, { action: 'add', kind: 'wish', quote: '网页上写的一句话' }] : [];
  return { args: list[step], last: messages.at(-1), step };
}
(async () => {
  try {
    fx = await startBrowserFixture({ prefix: 'ruyi-steward-agreed-', ok, config: { newLook: false, stewardProviderId: 'fake', permissionMode: 'auto', stewardPollMs: 2000, stewardThreadBriefV1: false, desktopMcp: { enabled: false, autodetect: false } },
      provider: async ctx => {
        const { args, last, step } = calls(ctx.messages), said = String(ctx.messages.findLast(message => message.role === 'user')?.content || '');
        if (said.startsWith('先做第一步')) return step ? (ctx.text('第一步好了，还剩两步。'), ctx.stop()) : ctx.toolCall('todo_write', { items: ['核对', '汇总', '交付'].map((text, i) => ({ id: 's' + i, text, status: i ? 'pending' : 'done' })) }, 'todo');
        if (said.startsWith('[收件箱]')) { ctx.text(reply('月报整理停下来了，我没有接着做。')); return ctx.stop(); }
        if (step === 5 && last?.role === 'tool') refused = JSON.parse(String(last.content));
        if (args) return ctx.toolCall('steward_agreement', args, 'call_' + step);
        ctx.text(reply(said.includes(BACK) ? '清单照旧，要放开按下面那两枚。' : said.includes(HOLD2) ? '好，两件都记下了。' : '记下了：月报整理那条，周五前我不动。')); ctx.stop();
      },
      prepare: async ({ request: ask, work }) => {
        const open = async title => (await ask('POST', '/api/sessions', { title, cwd: work })).json.session.id;
        thread = await open('月报整理'); handed = await open('供应商对账');
        await ask('PATCH', '/api/sessions/' + thread, { stewardWatch: true });
        await ask('PATCH', '/api/sessions/' + handed, { stewardWatch: true, stewardWatchNote: '先核对金额，拿不准的先问我' });
      } });
    const list = async () => (await fx.request('GET', '/api/steward/agreements')).json.entries;
    ok((await request(fx.appPort, 'GET', '/api/steward/agreements', null, 'invalid'))?.status === 403 && (await request(fx.appPort, 'POST', '/api/steward/agreements/remove', { id: 'x' }, 'invalid'))?.status === 403, 'both routes need the token');
    ok(JSON.stringify((await list()).map(row => row.kind)) === '["handover"]', 'before anything is said, only the sentence of the handing over is there');
    await fx.setLens('steward');
    await fx.evaluate(`(() => { const i = document.getElementById('stewardComposerInput'); i.value = ${JSON.stringify(HOLD + '。' + WISH + '。')}; i.dispatchEvent(new Event('input', { bubbles: true })); document.getElementById('stewardComposerSend').click(); return true; })()`);
    ok(await fx.waitForEval(`document.getElementById('stewardFeed').textContent.includes('记下了')`), 'the steward has answered');
    ok(refused?.error === 'quote_not_found', 'a sentence that the person never said does not get in');
    const box = `document.querySelector('.steward-agreed')`, words = `[...(${box}?.querySelectorAll('.steward-agreed-item') || [])].map(item => item.innerText)`;
    const openList = async () => { await fx.evaluate(`document.querySelector('.rail-pocket-item[data-pocket="agreed"]').click(), true`); const rows = await fx.waitForEval(`${words}.length ? ${words} : null`, 100); await sleep(300); return rows; };
    const closeList = () => fx.evaluate(`${box}.closest('.modal-backdrop').__cancel(), true`);
    const lang = code => fx.evaluate(`(async () => { const m = await import('/js/i18n.js'); await m.setLocale(${JSON.stringify(code)}); m.applyTranslations(document); return true; })()`);
    // Another language from here on. The page keeps the last one it showed and starts in it, so it is told before it is loaded again: told only by the
    // settings, it may draw the talk in the old language first, and lines that are drawn are not drawn again.
    const speak = async code => { await fx.request('POST', '/api/config', { locale: code }); await lang(code); await fx.reload(); await lang(code); await fx.setLens('steward'); };
    const fits = `(() => { const modal = ${box}.closest('.modal'), all = [...modal.querySelectorAll('*')]; return { page: document.documentElement.scrollWidth <= innerWidth, out: all.filter(n => n.getClientRects().length && n.getBoundingClientRect().right > modal.getBoundingClientRect().right + 1).length,
      cut: [...document.querySelectorAll('.rail-pocket-item')].filter(n => { const at = n.getBoundingClientRect(), hit = at.width && document.elementsFromPoint(at.left + at.width / 2, at.top + at.height / 2); return !hit || at.bottom > innerHeight || [...n.querySelectorAll('.rail-pocket-label')].some(one => one.scrollWidth > one.clientWidth + 1 && one.clientWidth); }).length }; })()`;
    for (const [code, widths] of [['zh-CN', [1280, 375]], ['en-US', [375, 1280]]]) {
      await lang(code);
      for (const width of widths) {
        await fx.resize(width, 900);
        if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); fs.writeFileSync(path.join(SHOTS, `page-${code}-${width}.png`), await fx.screenshot()); }
        const rows = await openList(), text = (rows || []).join('\n');
        ok(rows?.length === 5 && [HOLD, WISH, '合成一张总表', '供应商还没回信', '先核对金额', '月报整理', '供应商对账'].every(part => text.includes(part)), `${code} ${width}: five entries, with their threads`);
        ok(code === 'zh-CN' ? /到 .*00:00 为止/.test(text) && /管家的注：指以后/.test(text) : /Until .*\d/.test(text) && /Note of the steward/.test(text) && !/为止|说的/.test(text), `${code} ${width}: the day and the note, in the language of the page`);
        const room = await fx.evaluate(fits); ok(room.page && room.out === 0 && room.cut === 0, `${code} ${width}: nothing stands out of the page or is cut off (${JSON.stringify(room)})`);
        if (SHOTS) fs.writeFileSync(path.join(SHOTS, `list-${code}-${width}.png`), await fx.screenshot());
        await closeList();
      }
    }
    await lang('zh-CN'); await fx.request('POST', '/api/chat/say', { sessionId: thread, message: '先做第一步', whenIdle: 'run' });
    ok(await fx.waitForEval(`document.getElementById('stewardFeed').textContent.includes('我没有接着做')`, 600), 'the thread stops unfinished, and the steward tells him');
    // The button for exactly this step is drawn, and over it stands whose sentence holds the step back; a second line "not done" is then left out (4.0).
    for (const [code, step] of [['zh-CN', '你说过先别动这条线程。按下只做这一步，做完照旧先别动。'], ['en-US', 'You said to leave this thread alone. This does one step, and then it is left alone as before.']]) {
      await speak(code);
      const shown = await fx.waitForEval(`(() => { const feed = document.getElementById('stewardFeed'), need = [...feed.querySelectorAll('.steward-act-need')].map(one => one.textContent), reply = [...feed.querySelectorAll('.steward-msg-ruyi')].find(row => row.querySelector('.steward-act-need')); const now = reply ? { need, buttons: reply.querySelectorAll('.steward-act').length, notDone: [...reply.querySelectorAll('[data-receipt="action"]')].map(one => one.textContent) } : null; window.__shown = now; return need.at(-1) === ${JSON.stringify(step)} ? now : null; })()`, 300) || await fx.evaluate('window.__shown');
      ok(shown?.need.at(-1) === step && shown.buttons >= 1 && shown.notDone.length === 0, `${code}: the button says that it is his own sentence and that it does one step, and no line says the same again (${JSON.stringify(shown)})`);
      if (SHOTS) fs.writeFileSync(path.join(SHOTS, `wake-${code}-1280.png`), await fx.screenshot());
    }
    await speak('zh-CN'); await openList();
    const buttonOf = part => `[...${box}.querySelectorAll('.steward-agreed-item')].find(item => item.innerText.includes(${JSON.stringify(part)}) && (${part === WISH} || !item.innerText.includes(${JSON.stringify(WISH)}))).querySelectorAll('button')`;
    await fx.evaluate(`${buttonOf(HOLD)}[0].click(), true`);
    ok(await fx.evaluate(`${buttonOf(HOLD)}.length === 2 && ${box}.innerText.includes('可能马上接着做')`) && (await list()).length === 5, 'one click only asks, and says what will happen');
    if (SHOTS) fs.writeFileSync(path.join(SHOTS, 'ask-zh-CN-1280.png'), await fx.screenshot());
    await fx.evaluate(`${buttonOf(HOLD)}[1].click(), true`); ok(await fx.evaluate(`${buttonOf(HOLD)}.length === 1`), 'keep it: as before');
    await fx.evaluate(`${buttonOf(HOLD)}[0].click(), true`); await fx.evaluate(`${buttonOf(HOLD)}[0].click(), true`);
    ok(await fx.waitForEval(`${words}.length === 4 && ${box}.innerText.includes('已经拿掉了')`, 100) && !(await list()).some(row => row.kind === 'hold'), 'taken off: gone from the page and from the list');
    await fx.evaluate(`${buttonOf('先核对金额')}[0].click(), true`); await fx.evaluate(`${buttonOf('先核对金额')}[0].click(), true`); await fx.waitForEval(`${words}.length === 3`, 100);
    const head = (await fx.request('GET', '/api/sessions/' + handed)).json.session; ok(head.stewardWatchNote === '' && head.stewardWatch === true, 'the sentence of the handing over is gone from the thread, the steward still looks after it');
    await fx.request('POST', '/api/steward/agreements/remove', { id: (await list())[0].id });
    await fx.evaluate(`${buttonOf(WISH)}[0].click(), true`); await fx.evaluate(`${buttonOf(WISH)}[0].click(), true`); ok(await fx.waitForEval(`${words}.length === 2`, 100), 'taken off in another window in the meantime: no error, the list shows what is there');
    await closeList();
    // The button in the talk, in both languages; each of the two is pressed once.
    const tell = words => fx.evaluate(`(() => { const i = document.getElementById('stewardComposerInput'); i.value = ${JSON.stringify(words)}; i.dispatchEvent(new Event('input', { bubbles: true })); document.getElementById('stewardComposerSend').click(); return true; })()`);
    await tell(HOLD2 + '。' + WISH2 + '。'); await fx.waitForEval(`document.getElementById('stewardFeed').textContent.includes('两件都记下了')`);
    for (const row of await list()) if (row.text.includes(row.kind === 'hold' ? HOLD2 : WISH2)) ids[row.kind] = row.id;
    const BOTH = HOLD2 + '。' + WISH2, noted = code => fx.waitForEval(`(() => { const said = [...document.querySelectorAll('#stewardFeed [data-receipt="action"]')].map(one => one.textContent); return said.some(one => one.includes('供应商对账') && one.includes(${JSON.stringify(code === 'zh-CN' ? '记下了：先别动' : 'Noted: leave')})) ? said : null; })()`, 200);
    await tell(BACK); await fx.waitForEval(`document.getElementById('stewardFeed').textContent.includes('按下面那两枚')`);
    ok(ids.hold && ids.wish && (await list()).filter(row => [ids.hold, ids.wish].includes(row.id)).length === 2, 'his words alone change nothing');
    const groups = `[...document.querySelectorAll('#stewardFeed .steward-act-group')].slice(-2).map(box => [...box.children].map(one => one.innerText.trim()))`;
    const shorter = lang => new Date(until + 'T00:00').toLocaleString(lang, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }), week = '日一二三四五六'[day.getDay()];
    const zh = [['供应商对账', '你说过先别动这条线程，要动由你按。', `现在就放开\n改到 ${until.slice(5)} 00:00（周${week}）为止`], [BOTH, '这是你定下的，要改由你按。', '拿掉这条要求']];
    const en = [['供应商对账', 'You said to leave this thread alone, so this is up to you.', `Let it go on now\nOnly until ${shorter('en-US')}`], [BOTH, 'You asked for this, so changing it is up to you.', 'Take this wish off']];
    for (const [i, [code, want, press, done, left]] of [['zh-CN', zh], ['en-US', en, 'Let it go on now', 'Done: Let it go on now', ['wish']], ['zh-CN', zh.slice(1), '拿掉这条要求', '做了：拿掉这条要求', []]].entries()) {
      await speak(code);
      const shown = await fx.waitForEval(`(() => { const now = ${groups}.filter(box => box.length === 3); window.__groups = now; return now.flat().some(one => one === ${JSON.stringify(want[0][2])}) ? now : null; })()`, 200) || await fx.evaluate('window.__groups');
      ok(JSON.stringify(shown.slice(-want.length)) === JSON.stringify(want), `${code}: the buttons say what they do (${JSON.stringify(shown)})`);
      ok(await noted(code), `${code}: the line under the answer names the thread that is held: ${JSON.stringify(await noted(code))}`);
      for (const width of [1280, 375]) { await fx.resize(width, 900); await sleep(300); if (SHOTS) fs.writeFileSync(path.join(SHOTS, `press-${i}-${code}-${width}.png`), await fx.screenshot());
        const out = await fx.evaluate(`[...document.querySelectorAll('#stewardFeed .steward-act, #stewardFeed .steward-receipt')].filter(one => one.getBoundingClientRect().right > one.parentNode.getBoundingClientRect().right + 1).map(one => one.innerText)`); ok(!out.length, `${code} ${width}: no button and no line runs out of the talk ${JSON.stringify(out)}`); }
      if (!press) continue;
      await fx.resize(1280, 900); await fx.evaluate(`[...document.querySelectorAll('#stewardFeed .steward-act')].findLast(one => one.innerText.trim() === ${JSON.stringify(press)}).click(), true`);
      ok(await fx.waitForEval(`document.getElementById('stewardFeed').textContent.includes(${JSON.stringify(done)})`, 100), `${code}: one press, and it says so`); if (i === 1) ok(!await fx.evaluate(`document.querySelectorAll('#stewardFeed .steward-act-group').length && [...document.querySelectorAll('#stewardFeed .steward-act')].some(one => one.innerText.includes('Only until'))`), 'the other button for the same entry is gone with it');
      ok(JSON.stringify((await list()).filter(row => [ids.hold, ids.wish].includes(row.id)).map(row => row.kind)) === JSON.stringify(left), `${code}: this entry is gone, the other one is as it was`);
      // The wish is his whole message, and that says "leave it alone", too: the list says that this part is over.
      if (i === 1) for (const [now, said] of [['en-US', 'Leaving “供应商对账” alone, which this says as well, no longer counts. The rest does.'], ['zh-CN', '里面说的先别动「供应商对账」已经不算数了，别的照旧。']]) {
        await lang(now); const rows = await openList(); ok((rows || []).some(row => row.includes(WISH2) && row.includes(said)), `${now}: the row of the wish says that the thread is free again (${JSON.stringify((rows || []).filter(row => row.includes(WISH2)))})`);
        if (SHOTS) for (const width of [1280, 375]) { await fx.resize(width, 900); await sleep(200); fs.writeFileSync(path.join(SHOTS, `freed-${now}-${width}.png`), await fx.screenshot()); } await fx.resize(1280, 900); await closeList();
      }
    }
    await sleep(50); ok(fx.exceptions.length === 0, 'the page threw nothing' + (fx.exceptions[0] ? ': ' + fx.exceptions[0] : ''));
  } catch (error) { run.fail(error.stack || error); }
  finally { if (fx) await fx.close(); run.done(); }
})();
