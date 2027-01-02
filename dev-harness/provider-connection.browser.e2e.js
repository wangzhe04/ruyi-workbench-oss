'use strict';
require('./lib/self-isolate-home.js'); // 直跑时家目录自隔离（见 lib 头注）
// Real browser: the card of a service in the settings shows how it is connected (plan 167, 接1).
//  B1 four rows of one line each, no controls until "change"; the address that will be asked stands under the address field;
//  B2 an address with parameters, a header and an own place for the key, typed as a person types them; the line follows;
//  B3 a wrong header is marked, the save stops there; corrected, it is saved, and the page never got a value back;
//  B4 the card fits: nothing is wider than the card, in both themes and in a narrow window;
//  B5 a header whose value is hidden gets another name: the row asks for the value, the old name brings it back;
//  B6 no exception. RUYI_SHOTS=<folder> keeps pictures.
const fs = require('fs'), path = require('path');
const { startBrowserFixture, sleep } = require('./lib/browser-fixture');
const { createRunner } = require('./lib/harness');
const t = createRunner('PROVIDER CONNECTION BROWSER'), { ok } = t;
const SHOTS = process.env.RUYI_SHOTS || '';

(async () => {
  let fx = null;
  try {
    fx = await startBrowserFixture({ config: { newLook: false }, ok, prefix: 'ruyi-connection-' });
    const before = fx.exceptions.length;
    const shot = async name => { if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); const png = await fx.screenshot(); fs.writeFileSync(path.join(SHOTS, name + '.png'), Buffer.isBuffer(png) ? png : Buffer.from(String(png?.data || png), 'base64')); } };
    await fx.evaluate(`(() => { document.getElementById('appGearBtn').click(); document.getElementById('openSettingsBtn').click(); return true; })()`);
    ok((await fx.waitForEval(`document.querySelector('#providersList .prov-style-select') ? 1 : null`, 200)) === 1, 'B0 the settings show the cards');
    // After a save the page may draw the cards again at any moment: every helper looks at the card that stands there now.
    const helpers = `const card = { get now() { return [...document.querySelectorAll('#providersList .prov-card')].at(-1); }, querySelector: q => card.now.querySelector(q), querySelectorAll: q => card.now.querySelectorAll(q), scrollIntoView: () => card.now.scrollIntoView() }, wait = ms => new Promise(r => setTimeout(r, ms));
      const row = id => card.querySelector('[data-conn="' + id + '"]'), head = id => row(id).querySelector('.prov-conn-head'), said = id => row(id).querySelector('.prov-conn-value').textContent;
      const type = (el, value) => { el.focus(); el.value = value; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); };
      const field = name => card.querySelector('[data-prov-field="' + name + '"]'), asks = () => card.querySelector('.prov-real code').textContent;
      // The server answers when it can: wait for what is expected, not for a number of milliseconds. What is missing after ten seconds is reported by the check.
      const until = async done => { for (let i = 0; i < 200 && !done(); i++) await wait(50); }, marked = id => [...row(id).querySelectorAll('.prov-conn-bad')].filter(one => !one.hidden).map(one => one.textContent);`;
    const run = body => fx.evaluate(`(async () => { ${helpers} ${body} })()`);
    await fx.evaluate(`(async () => { document.getElementById('providerPresetSelect').value = 'openai-compatible'; document.querySelector('#settingsTabs button[data-stab="providers"]').click(); document.getElementById('addProviderBtn').click(); await new Promise(r => setTimeout(r, 300)); [...document.querySelectorAll('#providersList .prov-card')].at(-1).scrollIntoView(); return true; })()`);
    // On a busy computer the list is drawn once more just after it was opened: go on when the last card stays.
    await fx.evaluate(`(async () => { const last = () => [...document.querySelectorAll('#providersList .prov-card')].at(-1); for (let i = 0, was = null; i < 20 && was !== last(); i++) { was = last(); await new Promise(r => setTimeout(r, 800)); } last().scrollIntoView(); return true; })()`);
    const b1 = await run(`return { rows: ['place', 'extraHeaders', 'query', 'extraBaseUrls'].map(said), controls: card.querySelectorAll('.prov-conn input, .prov-conn select').length, heights: ['place', 'extraHeaders', 'query', 'extraBaseUrls'].map(id => Math.round(row(id).getBoundingClientRect().height)), line: card.querySelector('.prov-real').hidden };`);
    ok(b1.rows.join('|') === '自动|没有|没有|没有' && b1.controls === 0 && b1.heights.every(height => height > 0 && height < 48) && b1.line === true, 'B1 four quiet rows (' + JSON.stringify(b1) + ')');
    const b2 = await run(`type(field('baseUrl'), 'https://ai.corp.example/openai/v1?api-version=2024-10-21'); await until(() => said('query') !== '没有' && asks().includes('?')); const taken = { url: field('baseUrl').value, asks: asks(), query: said('query') };
      head('place').click(); type(field('keyPlace'), 'api-key'); type(card.querySelector('.prov-key-wrap input'), 'corp-key-0000-4411');
      head('extraHeaders').click(); type(field('extraHeadersName'), 'X-Department'); type(field('extraHeadersValue'), '销售'); await until(() => marked('extraHeaders').length);
      return { ...taken, place: said('place'), bad: marked('extraHeaders'), invalid: field('extraHeadersValue').getAttribute('aria-invalid'), secret: field('extraHeadersValue').type };`);
    ok(b2.url === 'https://ai.corp.example/openai/v1' && b2.asks === 'https://ai.corp.example/openai/v1/chat/completions?api-version=••••' && b2.query === 'api-version=••••' && b2.place === '放在 api-key', 'B2 the parameters move into their row and the line follows (' + JSON.stringify(b2) + ')');
    ok(b2.bad.length === 1 && b2.invalid === 'true' && b2.secret === 'password', 'B3 a value that HTTP does not allow is marked');
    await shot('company-wrong');
    const b3 = await run(`const saves = []; const real = window.fetch; window.fetch = (url, init) => { if (String(url).includes('/api/config')) saves.push(init.body); return real(url, init); };
      document.getElementById('saveConfigBtn').click(); await wait(500); const stopped = saves.length === 0;
      type(field('extraHeadersValue'), 'sales-east-7788'); await until(() => !marked('extraHeaders').length); document.getElementById('saveConfigBtn').click(); await until(() => window.state.config.providers.at(-1).extraHeaders?.['X-Department'] === '••••7788' && document.getElementById('saveConfigBtn').disabled); await wait(300); window.fetch = real;
      const one = window.state.config.providers.at(-1); return { stopped, sent: saves.length, one: { apiKey: one.apiKey, headers: one.extraHeaders, connection: one.connection } };`);
    ok(b3.stopped && b3.sent === 1 && b3.one.apiKey === '••••4411' && b3.one.headers['X-Department'] === '••••7788' && b3.one.connection.auth === 'api-key' && b3.one.connection.query[0].value === '••••0-21', 'B3 corrected, it is saved, and the page has masks (' + JSON.stringify(b3) + ')');
    // After a save the cards are drawn again: go on when the last one stays.
    await fx.evaluate(`(async () => { const last = () => [...document.querySelectorAll('#providersList .prov-card')].at(-1); for (let i = 0, was = null; i < 20 && was !== last(); i++) { was = last(); await new Promise(r => setTimeout(r, 800)); } return true; })()`);
    const b5 = await run(`card.scrollIntoView(); if (head('extraHeaders').getAttribute('aria-expanded') !== 'true') head('extraHeaders').click(); await until(() => asks());
      const now = () => ({ value: field('extraHeadersValue').value, invalid: field('extraHeadersValue').getAttribute('aria-invalid'), said: marked('extraHeaders').join() }), before = now();
      type(field('extraHeadersName'), 'X-Team'); await until(() => marked('extraHeaders').length); const renamed = now(); type(field('extraHeadersName'), 'x-department'); await until(() => !marked('extraHeaders').length); const back = now(); type(field('extraHeadersName'), 'X-Department'); return { before, renamed, back };`);
    ok(b5.before.value === '••••7788' && b5.renamed.value === '' && b5.renamed.invalid === 'true' && b5.renamed.said.includes('第 1 行的值要重新填一次') && b5.back.value === '••••7788' && b5.back.said === '', 'B5 a renamed header asks for its hidden value again (' + JSON.stringify(b5) + ')');
    const fits = `(() => { const card = [...document.querySelectorAll('#providersList .prov-card')].at(-1), box = card.getBoundingClientRect(); return [...card.querySelectorAll('.prov-conn *, .prov-real, .prov-exact')].filter(one => { const r = one.getBoundingClientRect(); return r.width && (r.right > box.right + 1 || r.left < box.left - 1); }).map(one => one.className || one.tagName); })()`;
    await run(`for (const id of ['place', 'extraHeaders', 'query', 'extraBaseUrls']) if (head(id).getAttribute('aria-expanded') !== 'true') head(id).click(); card.scrollIntoView(); await wait(400); return true;`);
    for (const [name, width, theme] of [['light', 1280, 'light'], ['dark', 1280, 'dark'], ['narrow', 420, 'light']]) {
      await fx.cdp.send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: false });
      await fx.evaluate(`document.documentElement.setAttribute('data-theme', '${theme}')`); await sleep(350);
      const wide = await fx.evaluate(fits); ok(Array.isArray(wide) && wide.length === 0, `B4 ${name}: nothing is wider than the card (${JSON.stringify(wide)})`); await shot('company-' + name);
    }
    ok(fx.exceptions.length === before, 'B6 no exception (' + JSON.stringify(fx.exceptions.slice(before)) + ')');
  } catch (error) { t.fail('fatal: ' + (error?.stack || error)); }
  finally { if (fx) await fx.close({ keepRoot: false }); }
  t.done({ exit: true });
})();
