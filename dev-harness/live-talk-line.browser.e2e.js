#!/usr/bin/env node
'use strict';
const fs = require('node:fs'), path = require('node:path');
require('./lib/self-isolate-home.js');
// 4.0 live talk with a service that answers at once (04ig, 13cf, public/js/talk-line.js) in a real browser. The service is a stand-in over a real WebSocket (lib/fake-talk-service.js).
//   A it is chosen in Settings, and the edge of the box says who hears
//   B it answers itself, and nothing enters a thread; it asks to hand something over: the words of the person go, not its own
//   C "done" without a record is cut off; "stop" is not sent there; without the name nothing is
//   D the service goes away: the sentence takes the usual way
const { sleep } = require('./lib/browser-fixture');
const { createRunner } = require('./lib/harness');
const { openNextLookPage, zh } = require('./lib/next-look-page');
const { talkFixture } = require('./lib/fake-talk-page');
const { startFakeTalk } = require('./lib/fake-talk-service');

const t = createRunner('LIVE TALK LINE BROWSER');
const { ok } = t, SHOTS = process.env.RUYI_SHOT_DIR || '';
const looks = { asked: [] };
const provider = async ctx => { const system = String(ctx.messages[0]?.role === 'system' ? ctx.messages[0].content : ''); if (!/^你是如意里的一个对话|^你是如意的管家，看得见全部的对话/.test(system)) return false; looks.asked.push(ctx.messages.at(-1).content); ctx.text('M'); ctx.stop(); return true; };

(async () => {
  let fx = null, talk = null, service = null, plan = () => {};
  try {
    talk = await talkFixture(); service = await startFakeTalk({ kind: 'qwen', answer: (turn, says) => plan(turn, says) });
    const page = await openNextLookPage({ ok, prefix: 'ruyi-live-line-', config: { newLook: true, liveTalk: true, liveTalkWay: 'live' }, provider, serverEnv: talk.serverEnv, browserArgs: talk.browserArgs });
    fx = page.fx; const { ids, press, wait } = page, on = body => fx.evaluate(`(() => { const $ = id => document.getElementById(id), q = one => document.querySelector(one); ${body} })()`);
    const shown_ = async () => (await fx.request('GET', '/api/status')).json.config;
    await fx.request('POST', '/api/config', { providers: [...(await shown_()).providers, { id: 'voice', label: 'Voice', type: 'openai-compat', baseUrl: service.url, apiKey: 'synthetic-voice-key', model: 'x', models: [{ id: 'x', label: 'x' }] }], liveTalkService: 'qwen', liveTalkProviderId: 'voice' });
    await wait(async () => (await fx.request('GET', '/api/talk/ear'))?.json?.local === true, 200);
    await talk.attach(fx); await fx.setLens('classic'); await fx.waitForEval(`document.querySelector('#railList li[data-session-id="${ids['首页']}"] .steward-board-thread-title') ? true : null`, 200); await press('首页'); await fx.waitForEval(`window.state.currentSession?.id === '${ids['首页']}' || null`, 200);
    const messages = async title => JSON.stringify((await fx.request('GET', '/api/sessions/' + ids[title]))?.json?.session?.messages || []), lineIs = part => fx.waitForEval(`document.querySelector('.talk-line')?.innerText.includes(${JSON.stringify(part)}) || null`, 100);
    const shot = async name => { if (SHOTS) fs.writeFileSync(path.join(SHOTS, name + '.png'), await fx.screenshot()); };

    ok((await fx.request('GET', '/api/talk/ear')).json.line === '千问' && !JSON.stringify(await shown_()).includes('synthetic-voice-key'), 'A1 the service that was chosen');
    await on(`$('composerVoiceBtn').click(); return 1`); ok(await fx.waitForEval(`document.querySelector('.talk-edge')?.innerText.includes('千问') || null`, 100) && service.opened.length === 0, 'A2 the edge says that it hears; nobody has spoken, so there is no line yet');

    const before = await messages('首页');
    plan = (_turn, says) => { says.words('是啊，'); says.sound(300); says.words('出去走走？'); says.sound(300); setTimeout(() => says.done(), 200); };
    await talk.say('今天天气真不错'); ok(await lineIs('是啊，出去走走？') && service.sound() > 600 && service.sound() < 2600, `B1 it answers at once, on the line above the box (${Math.round(service.sound())} ms of sound were sent)`); await shot('talk-line-1');
    ok(await messages('首页') === before && looks.asked.length === 0, 'B2 nothing of it is in the thread, no other model was asked');
    let told = []; plan = (turn, says) => { if (turn.results.length) { told = turn.results; says.words('好，交过去了。'); says.done(); return; } says.call('add_request', { what: '用它自己的话' }); says.done(); };
    await talk.say('把标题改短一点'); ok(await wait(async () => (await messages('首页')).includes('把标题改短一点'), 80) && !(await messages('首页')).includes('用它自己的话') && /还没有做完/.test(await wait(async () => told[0], 50) || ''), 'B3 it asks to hand something over: the thread gets the words of the person');
    await fx.waitForEval('!window.state.streaming || null', 200);

    plan = (_turn, says) => { says.words('标题已经改好了。'); says.sound(500); says.done(); };
    await talk.say('改好了没有'); ok(await lineIs(zh['talk.byRecord'].slice(0, 8)), 'C1 it says "done" and the record was not asked: cut off'); ok(await wait(async () => (await messages('首页')).includes('改好了没有'), 80), 'C1b and the thread is asked instead'); await fx.waitForEval('!window.state.streaming || null', 200);
    const heard = service.sound(); await talk.say('停', { ms: 500 }); ok(service.sound() === heard && !(await messages('首页')).includes('"停"'), 'C2 "stop" is heard here, its sound goes nowhere');
    await fx.evaluate(`Object.defineProperty(document, 'hasFocus', { configurable: true, value: () => false }), true`); await sleep(5200); const quiet = service.sound(); await talk.say('旁边的人在说话'); ok(service.sound() === quiet, 'C3 another program is in front and nobody said the name: no sound leaves this computer');
    await fx.evaluate('delete document.hasFocus, true');

    service.drop(); await sleep(300); await service.close(); service = null; await on(`document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); return 1`);
    await talk.say('加一行合计', { quiet: 1500 }); ok(await wait(async () => (await messages('首页')).includes('加一行合计'), 120), 'D1 the service is gone: the sentence takes the usual way'); ok(!await on(`return q('.talk-edge').innerText.includes('千问')`), 'D2 and for a minute the edge does not name it'); await shot('talk-line-2');
  } catch (error) { ok(false, 'the test itself: ' + (error?.stack || error)); } finally {
    if (fx) { ok(fx.exceptions.length === 0, 'Z no error on the page ' + fx.exceptions.join(' | ')); await fx.close(); }
    await service?.close(); talk?.close();
  }
  t.done({ exit: true });
})();
