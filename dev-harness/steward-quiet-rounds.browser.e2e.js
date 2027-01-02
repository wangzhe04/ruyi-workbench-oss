'use strict';
// Plan 170-8 on the page: scheduled rounds in which nothing happened are one grey line, however many they are, and never an empty answer.
// The rounds are put into the answers of the server on their way to the page (the real ones are in unit/steward-quiet-rounds and steward-long-run).
require('./lib/self-isolate-home.js');
const { createRunner } = require('./lib/harness');
const { startBrowserFixture } = require('./lib/browser-fixture');
const run = createRunner('STEWARD QUIET ROUNDS BROWSER');
let fx;
(async () => {
  try {
    fx = await startBrowserFixture({ prefix: 'ruyi-steward-quiet-browser-', ok: run.ok,
      config: { newLook: false, stewardProviderId: 'fake', stewardConversationRetention: 'forever', desktopMcp: { enabled: false, autodetect: false } },
      provider: async ctx => { ctx.text(JSON.stringify({ say: '好，我盯着。', why: '你说的', acts: [], actions: [] })); ctx.stop(); } });
    await fx.setLens('steward');
    await fx.waitForEval(`document.getElementById('stewardComposerInput')?.disabled === false || null`);
    await fx.evaluate(`(() => { const i = document.getElementById('stewardComposerInput'); i.value = '每半小时看一眼'; i.dispatchEvent(new Event('input', { bubbles: true })); document.getElementById('stewardComposerSend').click(); return true; })()`);
    run.ok(Boolean(await fx.waitForEval(`document.getElementById('stewardFeed').textContent.includes('好，我盯着。') || null`)), 'the talk has begun');
    await fx.evaluate(`(() => {
      const real = window.fetch, at = minutes => new Date(Date.now() + minutes * 60000).toISOString();
      const round = (minutes, quiet = 1) => [{ role: 'user', content: '[收件箱] 这是工作台的 1 条系统事件', meta: { origin: 'inbox', inboxSeqs: [minutes] }, createdAt: at(minutes) },
        { role: 'assistant', content: '{"say":"","why":"","acts":[],"actions":[]}', createdAt: at(minutes + 0.1), steward: { say: '', why: '', acts: [], actions: [], parsed: true, quiet, trigger: { kind: 'inbox', sessionId: 'sess_0123456789abcdef', title: '半小时巡检', turnSeq: 1 } } }];
      const more = [...round(1), ...round(31, 2), ...round(61), { role: 'user', content: '有什么新的吗？', createdAt: at(70) }, { role: 'assistant', content: '{"say":"都一样。"}', createdAt: at(71), steward: { say: '都一样。', why: '', acts: [], actions: [], trigger: { kind: 'user' } } }, ...round(91)];
      window.fetch = async (url, init) => { const reply = await real(url, init); if (!String(url).includes('/api/sessions/steward?')) return reply;
        const body = await reply.json(); body.session.messages.push(...more); return new Response(JSON.stringify(body), { status: reply.status, headers: { 'content-type': 'application/json' } }); };
      return true; })()`);
    const look = async language => {
      await fx.evaluate(`import('/js/i18n.js').then(m => m.setLocale('${language}')).then(() => true)`);
      await fx.setLens('classic'); await fx.setLens('steward');
      const seen = await fx.waitForEval(`(() => { const rows = [...document.querySelectorAll('#stewardFeed .steward-msg')]; return rows.filter(row => row.dataset.quiet).length === 2 ? { rows: rows.map(row => row.dataset.quiet || (row.querySelector('.steward-say')?.textContent || '').replace('※', '').trim()), lines: rows.filter(row => row.dataset.quiet).map(row => row.textContent.trim()),
        empty: rows.filter(row => !row.textContent.trim()).length, raw: document.getElementById('stewardFeed').textContent.includes('"acts"'), wide: document.documentElement.scrollWidth > document.documentElement.clientWidth } : null; })()`, 200);
      if (process.env.RUYI_SHOT) require('fs').writeFileSync(process.env.RUYI_SHOT + '-' + language + '.png', Buffer.from((await fx.cdp.send('Page.captureScreenshot', {})).data, 'base64'));
      return seen || { rows: await fx.evaluate(`[...document.querySelectorAll('#stewardFeed .steward-msg')].map(row => row.textContent.trim().slice(0, 40))`), lines: [] };
    };
    const zh = await look('zh-CN');
    run.ok(JSON.stringify(zh.rows.slice(-4)) === JSON.stringify(['4', '有什么新的吗？', '都一样。', '1']), `three answers in a row are one line that adds up their rounds (one was about two), a word of the person starts a new one (${JSON.stringify(zh.rows)})`);
    run.ok(/^定时巡检 4 次，管家没有动手，也没有要说的。最近一次 \d/.test(zh.lines[0] || ''), `it says how often and when (${zh.lines[0]})`);
    run.ok(zh.empty === 0 && zh.raw === false && zh.wide === false, 'no empty answer, no raw text, nothing wider than the page');
    const en = await look('en-US');
    run.ok(/^Scheduled rounds: 4\. The steward changed nothing and had nothing to report\. Last one: \d/.test(en.lines[0] || ''), `the same in English (${en.lines[0]})`);
    run.ok(fx.exceptions.length === 0, 'browser has no uncaught exceptions');
  } catch (error) { run.fail(error.stack || error); }
  finally { if (fx) await fx.close(); run.done(); }
})();
