#!/usr/bin/env node
'use strict';
const fs = require('node:fs'), path = require('node:path');
require('./lib/self-isolate-home.js');
// 4.0 live talk in a real browser, docs/architecture/live-talk.md. The microphone, the voice and the recognizer are stand-ins (lib/fake-talk-page.js); the page, the server and the way between are real.
//   A as shipped: nothing of it is there, a press writes into the box as before; Settings switch it on
//   B one place to talk: the first press asks, the edge says to whom, words stand in the box, the thread in view gets them; held; the steward's page
//   C "stop", and speaking while it reads aloud
//   D for another thread: named, three seconds; nobody; a card is not pressed by voice
//   E the name; a reload; two themes and a narrow window
const { sleep } = require('./lib/browser-fixture');
const { createRunner } = require('./lib/harness');
const { openNextLookPage, zh } = require('./lib/next-look-page');
const { talkFixture } = require('./lib/fake-talk-page');

const t = createRunner('LIVE TALK BROWSER');
const { ok } = t, SHOTS = process.env.RUYI_SHOT_DIR || '';
// What the model that only looks at a sentence answers; how often it was asked, and by whom.
const looks = { thread: 'M', steward: 'S', asked: [], turns: [] };
const wordsOf = ctx => { const last = [...ctx.messages].reverse().find(message => message?.role === 'user'); return typeof last?.content === 'string' ? last.content : (last?.content || []).map(part => part.text || '').join('\n'); };
const provider = async ctx => {
  const system = String(ctx.messages[0]?.role === 'system' ? ctx.messages[0].content : ''), who = /^你是如意里的一个对话/.test(system) ? 'thread' : /^你是如意的管家，看得见全部的对话/.test(system) ? 'steward' : '';
  if (who) { looks.asked.push(who + ': ' + wordsOf(ctx)); ctx.text(looks[who]); ctx.stop(); return true; }
  const words = wordsOf(ctx); looks.turns.push(words);
  if (/删掉旧的那份/.test(words) && !ctx.answered) { ctx.toolCall('powershell_run', { command: 'Remove-Item old.txt' }); return true; }
  if (/念三句/.test(words)) { ctx.text('第一句在这里。第二句也在这里。第三句还在这里。第四句不念。'); ctx.stop(); return true; }
  return false;
};

(async () => {
  let fx = null, talk = null;
  try {
    talk = await talkFixture();
    const page = await openNextLookPage({ ok, prefix: 'ruyi-live-talk-', config: { newLook: true }, provider, serverEnv: talk.serverEnv, browserArgs: talk.browserArgs });
    fx = page.fx; const { ids, press, wait } = page, on = body => fx.evaluate(`(() => { const $ = id => document.getElementById(id), q = one => document.querySelector(one); ${body} })()`);
    await talk.attach(fx); await fx.setLens('classic');
    const shot = async name => { if (SHOTS) fs.writeFileSync(path.join(SHOTS, name + '.png'), await fx.screenshot()); };
    const shown = async title => { await fx.waitForEval(`document.querySelector('#railList li[data-session-id="${ids[title]}"] .steward-board-thread-title') ? true : null`, 200); await press(title); return fx.waitForEval(`window.state.currentSession?.id === '${ids[title]}' || null`, 200); };
    const talkOf = async title => (await fx.request('GET', '/api/sessions/' + ids[title]))?.json, saidIn = async (title, words) => wait(async () => JSON.stringify((await talkOf(title))?.session?.messages || []).includes(words), 60);
    const saidNow = async (title, words) => JSON.stringify((await talkOf(title))?.session?.messages || []).includes(words);
    const edge = () => on(`return q('.talk-edge')?.innerText.replace(/\\s+/g, ' ').trim() || ''`), line = () => on(`return q('.talk-line')?.checkVisibility() ? q('.talk-line').innerText.replace(/\\s+/g, ' ').trim() : ''`);
    const lineIs = part => fx.waitForEval(`document.querySelector('.talk-line')?.innerText.includes(${JSON.stringify(part)}) || null`, 100), idle = () => fx.waitForEval('!window.state.streaming || null', 200);
    // When something did not come: what the component heard, who was asked and what the page shows, so that a slow computer can be told from a lost sentence.
    const scene = async () => JSON.stringify({ clips: talk.clips(), asked: looks.asked.slice(-2), turns: looks.turns.slice(-2), page: await on(`return { edge: q('.talk-edge')?.innerText, line: q('.talk-line')?.innerText, words: q('.talk-words')?.textContent, box: $('promptInput').value, streaming: window.state.streaming, said: __voice.said, now: __voice.now?.text, front: document.hasFocus(), last: [...document.querySelectorAll('.chat-pane .message')].at(-1)?.innerText.slice(0, 80), rows: [...document.querySelectorAll('#railList li')].map(one => one.innerText.replace(/\\s+/g, ' ').slice(0, 60)) }`) });
    // Answers to what was said before are read to their end.
    const readOut = async () => { for (let quietFor = 0; quietFor < 10; quietFor += 1) { if (await on('if (!__voice.now) return false; __voice.finish(); return true')) quietFor = 0; await sleep(100); } await on('__voice.said = []; return 1'); };
    const mic = () => on(`$('composerVoiceBtn').click(); return 1`), act = label => on(`const button = [...document.querySelectorAll('.talk-line button')].find(one => one.textContent === ${JSON.stringify(label)}); button?.click(); return Boolean(button)`);

    /* ═════ A as shipped ═════ */
    const ear = async () => (await fx.request('GET', '/api/talk/ear'))?.json;
    ok(await wait(async () => (await ear())?.local === true, 200), 'A1 a component of this computer that sends nothing out is an ear');
    ok((await ear()).on === false && (await fx.request('POST', '/api/talk/aim', { message: 'x' })).status === 409, 'A2 as shipped it is off, and the server refuses as well');
    await shown('首页'); await idle();
    await on(`$('composerVoiceBtn').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 })); return 1`); await sleep(450);
    ok(await on(`return __mic.asked === 0 && !q('.talk-edge') && !q('.talk-line')`), 'A3 off: a held microphone does nothing new, no microphone was asked for'); await on(`window.dispatchEvent(new PointerEvent('pointerup')); return 1`);
    await fx.request('POST', '/api/config', { liveTalk: true }); await fx.reload(); await shown('首页'); await sleep(300);
    ok(await on(`return window.state.config.liveTalk === true && __mic.asked === 0 && !q('.talk-edge')`), 'A4 switched on: still nobody listens');

    /* ═════ B one place to talk ═════ */
    await mic(); ok(await on(`return [...document.querySelectorAll('.talk-ways [data-way]')].map(one => one.dataset.way).join() === 'live,box' && __mic.asked === 0`), 'B1 the first press asks what the microphone is for, before the microphone is asked for'); await shot('talk-1-menu');
    await on(`q('.talk-ways [data-way="live"]').click(); return 1`);
    ok(await fx.waitForEval(`document.querySelector('.talk-edge')?.innerText.includes('在听') && window.__mic.open === 1 || null`, 100) && await edge() === `说给 首页 在听`, `B2 it listens, and says to whom (${await edge()})`);
    ok((await fx.request('GET', '/api/status'))?.json?.config?.liveTalkWay === 'live' || await on(`return window.state.config.liveTalkWay === 'live'`), 'B3 it is not asked again');
    const before = await on(`const r = q('.chat-pane .composer-box').getBoundingClientRect(); return [r.top, r.height].map(Math.round).join()`);
    talk.hears('把标题改短一点'); await talk.loud(true);
    ok(await fx.waitForEval(`document.querySelector('.talk-words')?.textContent === '把标题改短一点' || null`, 60), 'B4 the words stand in the box while one speaks');
    ok(await on(`const words = q('.talk-words').getBoundingClientRect(), field = $('promptInput').getBoundingClientRect(), r = q('.chat-pane .composer-box').getBoundingClientRect(); return Math.abs(words.left - field.left) <= 1 && Math.abs(words.top - field.top) <= 1 && $('promptInput').value === '' && [r.top, r.height].map(Math.round).join() === '${before}'`), 'B5 where typed words stand, and nothing moves'); await shot('talk-2-words');
    await talk.loud(false); ok(await fx.waitForEval(`document.querySelector('.talk-words')?.classList.contains('is-pale') || null`, 40), 'B6 pale after half a second of silence');
    ok(await saidIn('首页', '把标题改短一点') && looks.asked.at(-1).includes('把标题改短一点') && !await on(`return Boolean(q('.talk-words')?.textContent)`), 'B7 the thread in view looked at it and got it as if it had been typed');
    await idle(); await on(`$('promptInput').value = '写了一半'; $('promptInput').dispatchEvent(new Event('input', { bubbles: true })); return 1`);
    await talk.say('再加一张图'); ok(await saidIn('首页', '再加一张图') && await on(`return $('promptInput').value === '写了一半'`), 'B8 what was typed is still there'); await on(`$('promptInput').value = ''; $('promptInput').dispatchEvent(new Event('input', { bubbles: true })); return 1`); await idle();
    const asked = looks.asked.length;
    await on(`$('composerVoiceBtn').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 })); return 1`);
    ok(await fx.waitForEval(`document.querySelector('.talk-edge')?.innerText.includes('松开就交') || null`, 60), 'B9 held: it says that letting go sends'); await talk.say('按住说的这句', { quiet: 100 });
    await on(`window.dispatchEvent(new PointerEvent('pointerup')); $('composerVoiceBtn').click(); return 1`);
    ok(await saidIn('首页', '按住说的这句') && looks.asked.length === asked && (await edge()).includes('在听'), 'B10 it was surely meant for the one on the edge: nobody looks at it, and the click at the end does not switch the listening off'); await idle();
    await fx.setLens('steward'); ok(await fx.waitForEval(`document.querySelector('#stewardComposer .talk-edge')?.innerText.includes('管家') || null`, 60), 'B11 on his page it is for the steward'); await shot('talk-3-steward');
    await readOut(); await talk.say('管家，今天都怎么样了'); ok(await wait(async () => looks.turns.some(words => words.includes('今天都怎么样了')), 60), 'B12 and he gets it');
    await fx.waitForEval('window.__voice.said.length > 0 || null', 100); await fx.setLens('classic'); await shown('首页'); await sleep(200);

    /* ═════ C stop ═════ */
    await readOut(); await on('__voice.said = []; __voice.cancels = 0; return 1'); await talk.say('给我念三句');
    ok(await fx.waitForEval(`window.__voice.said.some(one => one.includes('第一句')) || null`, 200), `C1 what came of it is read aloud (${await on('return __voice.said.length > 0') || await scene()})`);
    talk.hears('停'); await talk.loud(true); const hushed = await fx.waitForEval(`window.__voice.cancels > 0 || null`, 20); await sleep(500); await talk.loud(false);
    ok(hushed && await lineIs(zh['talk.silent']), 'C2 silent as soon as somebody speaks, and "停" keeps it silent'); await sleep(1200);
    const quietAt = looks.asked.length; ok(!looks.asked.slice(-1)[0].includes('停') && !JSON.stringify(await talkOf('首页')).includes('"停"'), 'C3 no model and no thread has heard of it'); await shot('talk-4-stop');
    ok(await act(zh['talk.readOn']) && await fx.waitForEval(`window.__voice.now || null`, 40), 'C4 it can go on reading'); await on('__voice.finish(); return 1'); await sleep(200);
    ok(await fx.waitForEval(`!window.__voice.said.join('').includes('第四句') || null`, 5), 'C5 three sentences, no more'); await on('for (let i = 0; i < 5; i++) __voice.finish(); return 1');

    /* ═════ D for somebody else ═════ */
    await talk.say('翻译，日文那版标题太长了', { quiet: 1150 });
    ok(await lineIs('翻译') && looks.asked.length === quietAt && !await saidNow('翻译', '日文那版'), `D1 another thread, by its name: it is told, and has nothing yet (${await line()})`); await shot('talk-5-elsewhere');
    ok(await on(`return [...document.querySelectorAll('.talk-line button')].map(one => one.textContent).join()`) === [zh['talk.other'], zh['talk.stay'], zh['talk.no']].join(), 'D2 somebody else, here, or nobody');
    ok(await saidIn('翻译', '日文那版标题太长了') && !JSON.stringify(await talkOf('首页')).includes('日文那版'), 'D3 three seconds later it has the sentence, and the thread in view never heard of it');
    await sleep(500); await talk.say('翻译，这句说错了', { quiet: 1150 }); await lineIs('翻译'); await talk.say('不对'); await sleep(2500); ok(!await saidNow('翻译', '这句说错了'), 'D4 "wrong" in time takes it back');
    looks.thread = 'B'; looks.steward = 'X'; await talk.say('晚上吃什么呢'); ok(await lineIs(zh['talk.notMine']) && !JSON.stringify(await talkOf('首页')).includes('晚上吃什么'), 'D5 for nobody: nothing happens'); await shot('talk-6-nobody');
    looks.thread = 'M'; await talk.say('删掉旧的那份'); ok(await fx.waitForEval(`document.querySelector('.look-asked')?.checkVisibility() && document.body.innerText.includes('Remove-Item old.txt') || null`, 150), 'D6 the thread asks for leave to delete');
    // What waits for the person, and how often the thread went on with this. Whatever else asks the model meanwhile is no decision.
    const decided = async () => `${((await fx.request('GET', '/api/interventions'))?.json?.pending || []).map(one => one.requestId || one.id || one.toolName).join()} / ${looks.turns.filter(words => words.includes('删掉旧的那份')).length}`, was = await decided();
    await talk.say('好的删吧'); const points = await lineIs(zh['talk.pressYes']);
    const isNow = await decided();
    ok(points && was[0] !== ' ' && isNow === was && fs.existsSync(path.join(fx.work, '首页')), `D7 a spoken yes only points at the card (${points || await scene()}; ${was} → ${isNow}; the last turns: ${looks.turns.slice(-2).map(words => words.slice(0, 80)).join(' | ')})`); await shot('talk-7-card');
    await talk.say('不要'); ok(await fx.waitForEval(`!window.state.streaming || null`, 200), 'D8 a spoken no is taken'); await sleep(300);

    /* ═════ E the name, a reload, other windows ═════ */
    await fx.evaluate(`Object.defineProperty(document, 'hasFocus', { configurable: true, value: () => false }); window.dispatchEvent(new Event('blur')), true`);
    ok(await fx.waitForEval(`document.querySelector('.talk-edge')?.innerText.includes('叫「如意」再说') || null`, 100), `E1 another program is in front: only the name (${await edge()})`); const names = looks.asked.length; await shot('talk-8-name');
    await talk.say('这句不是跟它说的'); ok(looks.asked.length === names && !await on(`return Boolean(q('.talk-words')?.textContent)`) && !JSON.stringify(await talkOf('首页')).includes('不是跟它说的'), 'E2 what is said without it is not looked at, not shown, not kept');
    await talk.say('茹意，加一行合计'); ok(await saidIn('首页', '加一行合计') && !JSON.stringify(await talkOf('首页')).includes('茹意'), 'E3 the name as the recognizer wrote it, and the words behind it'); await idle();
    await fx.evaluate(`delete document.hasFocus, true`);
    await fx.reload(); ok(await fx.waitForEval(`document.querySelector('.talk-edge')?.innerText.includes('说给') || null`, 100), 'E4 after a reload it listens on');
    await shown('首页'); await fx.evaluate(`document.documentElement.setAttribute('data-theme', 'dark'), true`); await fx.resize(480, 800); talk.hears('窄窗口里的一句很长很长的话，要在框里折成好几行也不能把别的东西推出去，再长一点看看会怎么样'); await talk.loud(true); await fx.waitForEval(`document.querySelector('.talk-words')?.textContent.length > 20 || null`, 60);
    ok(await on(`const box = q('.chat-pane .composer-box').getBoundingClientRect(), edge = q('.talk-edge').getBoundingClientRect(), words = q('.talk-words').getBoundingClientRect(), send = $('sendBtn').getBoundingClientRect(); return document.documentElement.scrollWidth <= innerWidth && edge.right <= box.right && words.left >= box.left && words.right <= box.right && (words.bottom <= send.top + 1 || words.right <= send.left + 1)`), 'E5 480 pixels, dark: nothing out of the box and nothing over the buttons'); await shot('talk-9-narrow');
    await talk.loud(false); await sleep(1300); await fx.resize(1280, 800);
    await mic(); ok(await fx.waitForEval(`!document.querySelector('.talk-edge') && window.__mic.open === 0 || null`, 40), 'E6 a press ends the listening, and the microphone is closed');
    await on(`window.state.config.liveTalkWay = 'box'; document.dispatchEvent(new CustomEvent('ruyi:config-changed')); $('promptInput').value = ''; $('composerVoiceBtn').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 })); return 1`);
    const held = () => fx.waitForEval(`document.querySelector('.talk-edge')?.innerText.includes('松开就交') && window.__mic.open === 1 || null`, 60); await held(); await on(`document.dispatchEvent(new CustomEvent('ruyi:config-changed')); return 1`); await sleep(200);
    ok(await held(), 'E7 held: some other setting was changed, and it goes on'); talk.hears('说到一半的这句'); await talk.loud(true); const halfSaid = await fx.waitForEval(`document.querySelector('.talk-words')?.textContent.includes('说到一半') || null`, 300);
    await on(`window.state.config.liveTalk = false; document.dispatchEvent(new CustomEvent('ruyi:config-changed')); return 1`);
    const inBox = await fx.waitForEval(`!document.querySelector('.talk-edge') && window.__mic.open === 0 && document.getElementById('promptInput').value === '说到一半的这句' || null`, 300);
    ok(halfSaid && inBox, `E8 switched off while it is held: the microphone is closed, and what was said stands in the box (${inBox || await scene()})`); await talk.loud(false);
    const askedFor = await on('return __mic.asked'); await on(`window.dispatchEvent(new PointerEvent('pointerup')); $('composerVoiceBtn').click(); return 1`); await sleep(1500);
    ok(!await saidNow('首页', '说到一半的这句') && await on('return __mic.open') === 0 && await on('return __mic.asked') === askedFor, 'E9 and letting go sends nothing, and the click at its end opens no microphone');
    await fx.request('POST', '/api/config', { liveTalk: false }); await fx.reload(); await sleep(500); ok(await on(`return !q('.talk-edge') && __mic.asked === 0`), 'E10 switched off: as shipped');
  } catch (error) { ok(false, 'the test itself: ' + (error?.stack || error)); } finally {
    if (fx) { ok(fx.exceptions.length === 0, 'Z no error on the page ' + fx.exceptions.join(' | ')); await fx.close(); }
    talk?.close();
  }
  t.done({ exit: true });
})();
