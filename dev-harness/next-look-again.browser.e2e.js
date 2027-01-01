#!/usr/bin/env node
'use strict';
require('./lib/self-isolate-home.js');
// 4.0 in a real browser: a message that did not get through, in the new look. The services are played by the test and answer over HTTP.
//   A no credit: the first button opens the list of models, and the one that is chosen gets the same message with its file, once
//   B the same failure again is the same card, which says how often; another failure is a card of its own
//   C the list opened in any other way sends nothing, and neither does one that is shut again
//   D a service that had a problem: try again is still the first button; the page of today keeps its buttons and shows each failure
// RUYI_SHOT_DIR=<folder>: pictures of it.
const fs = require('fs'), path = require('path');
const { startBrowserFixture, sleep } = require('./lib/browser-fixture');
const { startFakeProvider, textFrames } = require('./lib/fake-openai-provider');
const { createRunner } = require('./lib/harness');
const { en, zh } = require('./lib/next-look-page');

const t = createRunner('NEXT LOOK AGAIN BROWSER'), { ok } = t;
const q = JSON.stringify, LINE = '把三季度三个分公司的销售明细合并成一张表', SECOND = '再查一下华东降得最多的客户', FILE = '华东.csv';
const broke = { status: 402, json: { error: { message: 'Insufficient Balance', type: 'unknown_error', param: null, code: 'invalid_request_error' } } };
const unknown = { status: 400, json: { error: { message: 'Model Not Exist', type: 'invalid_request_error', code: 'model_not_found' } } };

(async () => {
  let fx = null, poor = null, rich = null, says = broke;
  const asked = service => service.requests.filter(one => one.tools.length).map(one => q(one.messages.filter(m => m.role === 'user').at(-1)?.content));
  try {
    poor = await startFakeProvider({ handler: () => says }); rich = await startFakeProvider({ handler: () => textFrames('三张表合并好了，共 120 笔。') });
    const service = (id, label, fake, model) => ({ id, label, type: 'openai-compat', baseUrl: fake.url, apiKey: 'browser-fixture-auth-only', model, models: [{ id: model, label: model }] });
    let id = '';
    fx = await startBrowserFixture({ ok, prefix: 'ruyi-again-', width: 1440, height: 900, config: { theme: 'light', uiMode: undefined, newLook: true, permissionMode: 'bypass', toolLoadingMode: 'full', activeProvider: 'deepseek',
      providers: [service('deepseek', 'DeepSeek', poor, 'deepseek-chat'), service('kimi', 'Kimi', rich, 'kimi-k3')] },
    prepare: async f => { fs.writeFileSync(path.join(f.work, FILE), '城市,金额\n南京,100\n'); id = (await f.request('POST', '/api/sessions', { title: '三季度销售明细', cwd: f.work }))?.json?.session?.id; } });
    const on = body => fx.evaluate(`(() => { const $ = id => document.getElementById(id), all = (kind, host = document) => [...host.querySelectorAll(kind)], seen = node => Boolean(node?.checkVisibility()); ${body} })()`);
    const until = async (body, tries = 300) => { for (let i = 0; i < tries; i++) { const got = await on(body); if (got) return got; await sleep(50); } return null; };
    const press = async (selector, i = 0) => { const where = await on(`const node = all(${q(selector)}).filter(seen).at(${i}); if (!node) return null; node.scrollIntoView({ block: 'nearest' }); const r = node.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]`); if (!where) return false;
      for (const type of ['mousePressed', 'mouseReleased']) await fx.cdp.send('Input.dispatchMouseEvent', { type, x: where[0], y: where[1], button: 'left', clickCount: 1 }); await sleep(80); return true; };
    const dir = process.env.RUYI_SHOT_DIR, shots = async name => {
      if (dir) for (const theme of ['light', 'dark']) for (const width of [1440, 1100, 375]) {
        await on(`document.documentElement.dataset.theme = '${theme}'; return 1`); await fx.resize(width, width > 400 ? 900 : 740); await sleep(250); fs.mkdirSync(dir, { recursive: true });
        let png = null; for (let i = 0; i < 4 && !png; i++) png = await fx.screenshot().catch(() => sleep(500)); if (png) fs.writeFileSync(path.join(dir, `${name}-${width}-${theme}.png`), png);
      }
      await on(`document.documentElement.dataset.theme = 'light'; return 1`); await fx.resize(1440, 900);
    };
    const send = text => on(`const box = $('promptInput'); box.value = ${q(text)}; box.dispatchEvent(new Event('input', { bubbles: true })); $('sendBtn').click(); return 1`);
    const rest = async service => { const n = service.requests.length; await until(`return !window.state.streaming && !document.querySelector('#messages .live-turn') && document.getElementById('messages').getAttribute('aria-busy') !== 'true'`); await sleep(400); return service.requests.length - n; };
    const cards = () => on(`return all('#messages .error-card').filter(seen).map(card => ({ title: card.querySelector('.error-card-title').textContent, tries: card.querySelector('.look-tries')?.textContent || '', buttons: all('button', card).filter(seen).map(one => one.textContent), first: !card.querySelector('.error-card-btn').matches('.is-secondary') }))`);
    const mine = () => on(`return all('#messages .message.user .bubble').filter(seen).map(one => one.textContent.trim())`);

    /* ═════ A out of money ═════ */
    await fx.setLens('classic'); await until(`return Boolean(document.querySelector('#railList li[data-session-id="${id}"] .steward-board-thread-title'))`); await on(`document.querySelector('#railList li[data-session-id="${id}"] .steward-board-thread-title').click(); return 1`); await until(`return window.state.currentSession?.id === '${id}'`);
    await on(`const data = new DataTransfer(); data.items.add(new File(['城市,金额\\n南京,100\\n'], ${q(FILE)}, { type: 'text/csv' })); $('fileInput').files = data.files; $('fileInput').dispatchEvent(new Event('change', { bubbles: true })); return 1`);
    ok(await until(`return all('#attachmentTray .attachment-pill:not(.uploading)').length === 1`), 'A0 a file lies with the message');
    await send(LINE); await until(`return seen(document.querySelector('#messages .error-card'))`); await rest(poor);
    let list = await cards();
    ok(list.length === 1 && list[0].title === zh['error.turn.credit.title'].replace('{{provider}}', 'DeepSeek') && list[0].buttons[0] === zh['error.turn.another'] && list[0].first && !list[0].tries, `A1 it says what is wrong, and the first button is another model (${q(list)})`);
    await shots('no-credit');

    /* ═════ B the same again ═════ */
    const retry = () => on(`all('#messages .message.user [data-act="retry"]').at(-1).click(); return 1`); await retry();
    await until(`return window.state.currentSession.messages.filter(one => one.role === 'assistant').length === 2`); await rest(poor); list = await cards();
    ok(list.length === 1 && list[0].tries === zh['error.turn.tries'].replace('{{n}}', 2) && list[0].buttons[0] === zh['error.turn.another'] && (await mine()).length === 1, `B1 the same failure again: one card, one message, 「试了 2 次」 (${q([list, await mine()])})`);
    await shots('no-credit-again');

    /* ═════ C nothing is sent by the way ═════ */
    const before = [poor.requests.length, rich.requests.length], unsent = () => q([poor.requests.length, rich.requests.length]) === q(before);
    const menu = () => on(`const node = all('#threadChips .steward-chip-menu').find(seen); return node ? node.querySelector('.look-head').textContent : ''`);
    await press('#messages .error-card-btn'); await until(`return all('#threadChips .steward-chip-menu').some(seen)`);
    ok(await menu() === zh['error.turn.pick'], `C1 the button opens the list, which says what it is for (${await menu()})`); await shots('choose-another');
    await fx.escape(); await sleep(300); ok(!await menu() && unsent(), 'C2 shut again: nothing was sent');
    await press('#threadChips [data-chip="model"]'); await until(`return all('#threadChips .steward-chip-menu').some(seen)`); ok((await menu()).startsWith(zh['look.model.title']), `C3 opened under the box it is the list as always (${await menu()})`);
    await press('.steward-chip-menu [data-model-id="kimi-k3"]'); await until(`return window.state.currentSession.engineRoute?.providerId === 'kimi'`); await sleep(500); ok(unsent(), 'C4 and choosing there sends nothing');
    await press('#threadChips [data-chip="model"]'); await until(`return all('#threadChips .steward-chip-menu').some(seen)`); await press('.steward-chip-menu [data-model-id="deepseek-chat"]'); await until(`return window.state.currentSession.engineRoute?.providerId === 'deepseek'`); await sleep(300);
    await on(`const box = $('promptInput'); box.value = '还没写完的一句'; box.dispatchEvent(new Event('input', { bubbles: true })); return 1`);
    await press('#messages .error-card-btn'); await until(`return all('#threadChips .steward-chip-menu').some(seen)`); await press('.steward-chip-menu [data-model-id="kimi-k3"]');
    await until(`return window.state.currentSession.messages.filter(one => one.role === 'assistant').length === 3`); await rest(rich);
    const got = asked(rich);
    ok(got.length === 1 && got[0].includes(LINE) && got[0].includes(FILE) && asked(poor).length === 2, `C5 the one that is chosen gets the same message with its file, once (${q(got).slice(0, 300)})`);
    ok(await on(`return $('promptInput').value === '还没写完的一句' && all('#attachmentTray .attachment-pill').length === 0 && all('#messages .message.assistant').at(-1).textContent.includes('三张表合并好了')`), 'C6 it is answered, and what was being written is still in the box');
    const signs = await on(`return all('#messages .look-sign').filter(seen).map(node => node.textContent)`);
    ok(signs.length === 2 && / · deepseek-chat · DeepSeek$/.test(signs[0]) && / · kimi-k3 · Kimi$/.test(signs[1]), `C7 the grey line names the service, now that there are several (${q(signs)})`);
    await shots('another-answered'); await on(`const box = $('promptInput'); box.value = ''; box.dispatchEvent(new Event('input', { bubbles: true })); return 1`);

    /* ═════ D other failures ═════ */
    await fx.request('PATCH', `/api/sessions/${id}`, { engineRoute: { engine: 'openai', providerId: 'deepseek', model: 'deepseek-chat' }, engineRouteScope: 'thread' }); await until(`return window.state.currentSession.engineRoute?.providerId === 'deepseek'`);
    says = unknown; await send(SECOND); await until(`return window.state.currentSession.messages.filter(one => one.role === 'assistant').length === 4`); await rest(poor); list = await cards();
    ok(list.at(-1).title === zh['error.turn.notFound.title'].replace('{{provider}}', 'DeepSeek') && list.at(-1).buttons[0] === zh['error.turn.another'], `D1 a model that is gone, by the code of the service (${q(list.at(-1))})`);
    says = { status: 400, json: { error: { message: 'temperature must be 1' } } }; await retry(); await until(`return window.state.currentSession.messages.filter(one => one.role === 'assistant').length === 5`); await rest(poor); list = await cards();
    ok(list.length === 3 && !list.at(-1).tries && list.at(-1).buttons[0] === zh['chat.retry'], `D2 another failure is a card of its own, and here try again comes first (${q(list.slice(1))})`);
    await fx.evaluate(`import('/js/i18n.js').then(m => m.setLocale('en-US'))`); await sleep(400); list = await cards();
    ok(list[0].tries === en['error.turn.tries'].replace('{{n}}', 2), `D3 in English (${q(list[0])})`); await fx.evaluate(`import('/js/i18n.js').then(m => m.setLocale('zh-CN'))`);
    await fx.request('POST', '/api/config', { newLook: false }); await fx.cdp.send('Page.reload'); await sleep(1500); await until(`return document.documentElement.dataset.look !== 'next' && all('#messages .error-card').length === 4`); list = await cards();
    ok(list.length === 4 && list.every(one => !one.tries && !one.buttons.includes(zh['error.turn.another'])), `D4 the page of today shows each failure, with the buttons it had (${q(list.map(one => one.buttons))})`);
    ok(fx.exceptions.length === 0, `Z no error on the page${fx.exceptions.length ? ': ' + fx.exceptions.slice(0, 3).join(' | ') : ''}`);
  } catch (error) { t.fail('fatal: ' + (error && error.stack || error)); }
  finally { if (fx) await fx.close(); for (const fake of [poor, rich]) await fake?.close(); }
  t.done({ exit: true });
})();
