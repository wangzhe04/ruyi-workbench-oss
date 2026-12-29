#!/usr/bin/env node
'use strict';
require('./lib/self-isolate-home.js');
// 3.5 面4: what a connected service asks for itself, in the new look. The fields and the rules are those of the page of today (connector-questions.browser.e2e.js); here is where they stand:
//   A in the talk, without a window: who gets the answer, its address, no passwords; words of the large box are not taken for it
//   B from another thread: the card names the service, too; "do not answer" is a plain no
//   C a control (a number, a date, a long list, a switch) is filled in there and arrives as what it is
const fs = require('fs'), path = require('path');
const { createRunner } = require('./lib/harness');
const { startTwoViews } = require('./lib/two-views-page');
const { startFakeMcp, say, words } = require('./lib/fake-mcp-remote');
const t = createRunner('NEXT LOOK FORM BROWSER');
const { ok } = t, q = JSON.stringify;

(async () => {
  let p = null, server = null;
  try {
    server = await startFakeMcp({ speaks: 'new' });
    const fields = { count: { type: 'integer', title: 'Count', default: 3 }, city: { type: 'string', title: 'City', enum: Array.from({ length: 20 }, (_, i) => 'Town ' + i) } }, ask = (message, properties) => ({ a: { method: 'elicitation/create', params: { message, requestedSchema: { properties, required: Object.keys(properties) } } } });
    server.rule = msg => msg.method !== 'tools/call' || msg.params.name !== 'echo' ? undefined : msg.params.inputResponses ? { status: 200, body: say(msg.id, { resultType: 'complete', ...words('ROOM_DONE') }) }
      : { status: 200, body: say(msg.id, { resultType: 'input_required', requestState: 's', inputRequests: msg.params.arguments?.message === 'form' ? ask('Details, please.', fields) : ask('Who is coming?', { guest: { type: 'string', title: 'Guest' } }) }) };
    p = await startTwoViews({ ok, prefix: 'ruyi-next-look-form-', config: { newLook: true, theme: 'light', permissionMode: 'bypass', toolLoadingMode: 'full', externalMcpServers: [{ id: 'svc', label: '订房服务', enabled: true, transport: 'http', url: server.url }] },
      provider(c) {
        const at = c.messages.findLastIndex(m => m.role === 'user'), said = q(c.messages[at]?.content || '');
        if (!said.includes('订房') || c.messages.slice(at + 1).some(m => m.role === 'tool')) return false;
        c.toolCall('svc__echo', { message: said.includes('订房填表') ? 'form' : 'x' }); return true;
      } });
    const { a, b, at, ev, until, eventually, bench, type, send, channel, toasts, fx } = p, zh = await ev(`fetch('/locales/zh-CN.json').then(r => r.json())`), named = (key, name) => zh[key].replace('{{name}}', name);
    const shot = async name => { if (process.env.RUYI_SHOT_DIR) fs.writeFileSync(path.join(process.env.RUYI_SHOT_DIR, 'form-' + name + '.png'), await fx.screenshot()); };
    const sent = () => server.calls.filter(row => row.method === 'tools/call' && row.params.inputResponses).map(row => row.params.inputResponses.a), press = selector => ev(`(n => n ? (n.click(), true) : false)(document.querySelector(${q(selector)}))`), rest = () => new Promise(go => setTimeout(go, 750));
    const fill = (selector, value) => ev(`(n => { n.value = ${q(value)}; n.dispatchEvent(new Event('input', { bubbles: true })); return true; })(document.querySelector(${q(selector)}))`), windows = () => ev(`document.querySelectorAll('.modal-backdrop:not(.hidden)').length`);

    /* ═════ A ═════ */
    await bench(a); await type(at.bench, '订房一'); await send(at.bench); await until(`document.querySelector('.look-asking .look-form textarea') ? 1 : null`); await rest(); await shot('talk');
    const text = await ev(`document.querySelector('.look-asking').innerText`); ok(text.includes(named('ask.direct.title', '订房服务')) && text.includes(named('ask.direct.introTitle', '订房服务')) && text.includes(server.url) && text.includes(zh['ask.direct.noSecrets']) && await windows() === 0, `A1 it stands in the talk and says who gets the answer, where that is, and what not to write (${q(text.slice(0, 160))})`);
    ok(await ev(`document.getElementById('promptInput').placeholder`) === zh['look.ask.above'], 'A2 the box does not say that it answers');
    await type(at.bench, '葛丽丝'); await new Promise(go => setTimeout(go, 900)); await send(at.bench); ok(await eventually(async () => (await toasts()).some(one => one.includes('卡片') || one.includes('窗口'))) && await ev(`document.getElementById('promptInput').value`) === '葛丽丝' && !sent().length, 'A3 words of the box are refused with the reason, and stay there'); await type(at.bench, '');
    await fill('.look-asking textarea', '葛丽丝·霍珀'); await rest(); ok(await press('.look-asking [data-focus="submit"]') && await until(`document.querySelector('.look-asked') ? null : 1`) && await eventually(() => sent().length === 1) && q(sent()[0].content) === q({ guest: '葛丽丝·霍珀' }), `A4 the service gets what was filled in (${q(sent())})`);
    await channel(a.id, 'turn'); ok(!(await ev(`document.getElementById('messages').innerText`)).includes('葛丽丝'), 'A5 and the talk does not keep it');

    /* ═════ B ═════ */
    const openCard = async message => {
      void p.elsewhere(b, message);
      await until(`document.querySelector('.look-knock')?.textContent.includes('订房服务') ? 1 : null`); await rest();
      await press('.look-knock [data-focus^="do:"]'); await until(`document.querySelector('.look-card textarea') ? 1 : null`); await rest();
    };
    await openCard('订房二'); await shot('card');
    ok((await ev(`document.querySelector('.look-card').innerText`)).includes(server.url), 'B1 the card says who gets the answer');
    await fill('.look-card textarea', 'draft');
    ok(await ev(`import('/js/i18n.js').then(async ({ setLocale, t }) => {
      const card = document.querySelector('.look-card');
      await setLocale('en-US');
      return card.isConnected && card.querySelector('textarea').value === 'draft'
        && card.querySelector('.ask-direct-decline').textContent === t('ask.direct.decline')
        && card.querySelector('[data-focus="submit"]').textContent === t('ask.submit');
    })`), 'B1a changing language keeps the draft and translates both answers');
    await ev(`import('/js/i18n.js').then(m => m.setLocale('zh-CN'))`); await rest();
    await ev(`(() => {
      const real = window.fetch;
      window.fetch = async (url, opts) => {
        if (url !== '/api/chat/answer') return real(url, opts);
        const { declined } = JSON.parse(opts.body);
        if (declined) window.fetch = real;
        const code = declined ? 'question.delivery_failed' : 'question.value_protected';
        return Response.json({ ok: false, error: { code, params: { kinds: ['EMAIL'] } } }, { status: 409 });
      };
      return true;
    })()`);
    await press('.look-card [data-focus="submit"]');
    ok(await until(`document.querySelector('.look-card .ask-direct-protected button') ? 1 : null`), 'B1b a protected answer asks for confirmation');
    await rest(); await press('.look-card .ask-direct-decline');
    ok(await until(`document.querySelector('.look-card .ask-direct-decline:enabled') && !document.querySelector('.ask-direct-protected') && document.querySelector('.look-card textarea').value === 'draft' ? 1 : null`), 'B1c a failed decline keeps the draft and removes the confirmation');
    await press('.look-card .ask-direct-decline'); ok(await until(`document.querySelector('.look-card') ? null : 1`) && await eventually(() => sent().length === 2) && q(sent()[1]) === q({ action: 'decline' }), 'B2 "do not answer" is a plain no'); await channel(b.id, 'turn');

    /* ═════ C ═════ */
    await type(at.bench, '订房填表'); await send(at.bench); await until(`document.querySelector('.look-asking .ask-pick-row') ? 1 : null`); await rest(); await shot('controls');
    const before = await ev(`document.querySelector('.look-asking [data-focus="submit"]').disabled`); await fill('.look-asking input[inputmode=numeric]', '5'); await fill('.look-asking input[type=search]', 'town 17'); await press('.look-asking .ask-pick-row:not([hidden]) input'); await new Promise(go => setTimeout(go, 2500));
    ok(before && await ev(`document.querySelector('.look-asking input[inputmode=numeric]').value`) === '5', 'C1 what was filled in stays while the seconds run'); await press('.look-asking [data-focus="submit"]');
    ok(await eventually(() => sent().length === 3) && q(sent()[2].content) === q({ count: 5, city: 'Town 17' }), `C2 the service gets a number and a name (${q(sent()[2])})`);

    await openCard('订房三'); await fill('.look-card textarea', 'late');
    const questionId = await ev(`(() => {
      const real = window.fetch;
      window.fetch = async (url, opts) => {
        if (url === '/api/chat/answer') {
          window.fetch = real;
          await new Promise(resolve => { window.resumeAnswer = resolve; });
        }
        return real(url, opts);
      };
      return document.querySelector('.look-card').dataset.id;
    })()`);
    await press('.look-card [data-focus="submit"]'); await until(`window.resumeAnswer ? 1 : null`);
    await fx.request('POST', '/api/chat/answer', { sessionId: b.id, questionId, window: true, declined: true, isError: true, answers: [] });
    ok(await until(`document.querySelector('.look-card') ? null : 1`), 'D1 settlement removes the card while the submission is pending');
    await ev(`window.resumeAnswer(), delete window.resumeAnswer`);
    ok(await eventually(async () => (await toasts()).includes(zh['error.api.questionNotPending'])), 'D2 the late rejection explains that the question ended');
    ok(fx.exceptions.length === 0, `Z no error on the page (${q(fx.exceptions).slice(0, 300)})`);
  } catch (error) { t.fail('fatal: ' + (error && error.stack || error)); }
  finally { await p?.close(); await server?.close(); }
  t.done({ exit: true });
})();
