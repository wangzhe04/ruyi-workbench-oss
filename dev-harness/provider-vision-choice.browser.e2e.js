#!/usr/bin/env node
'use strict';
require('./lib/self-isolate-home.js');
// 3.5: "can this model look at pictures?" on the page. A service without a choice stands on automatic and says what Ruyi found out about its
// model; a tick of 3.4 stands on enabled; a no is saved, survives a reload, and can be taken back. Then a picture that is pasted for
// a model that nobody knows and whose service refuses it: one line in the answer, and the person pressed nothing a second time.
const fs = require('node:fs'), path = require('node:path');
const { startBrowserFixture, sleep } = require('./lib/browser-fixture');
const { createRunner } = require('./lib/harness');
const { startFakeProvider, textFrames } = require('./lib/fake-openai-provider');
const t = createRunner('PROVIDER VISION CHOICE BROWSER'), { ok } = t;
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
(async () => {
  let fx = null, fake = null; const asked = [];
  try {
    fake = await startFakeProvider({ handler: req => {
      const picture = JSON.stringify(req.body).includes('image_url'); if (req.stream && /What is on it/.test(JSON.stringify(req.messages))) asked.push(picture);
      return picture ? { status: 400, json: { error: { message: 'unknown variant `image_url`, expected `text`' } } } : textFrames('I read the words.');
    } });
    const own = { type: 'openai-compat', baseUrl: fake.url, apiKey: 'browser-fixture-auth-only' };
    fx = await startBrowserFixture({ ok, prefix: 'ruyi-vision-choice-', config: { desktopMcp: { enabled: false, autodetect: false }, providers: [
      { ...own, id: 'fake', label: 'Fake', model: 'fake-model', models: [{ id: 'fake-model' }] }, { ...own, id: 'known', label: 'Known', model: 'gpt-4o', models: [{ id: 'gpt-4o' }, { id: 'glm-4.6' }], vision: false },
      { ...own, id: 'ticked', label: 'Ticked', model: 'glm-4.6', models: [{ id: 'glm-4.6' }], vision: true }] } });
    const open = async () => {
      await fx.evaluate(`(() => { document.getElementById('appGearBtn').click(); document.getElementById('openSettingsBtn').click(); document.querySelector('#settingsTabs button[data-stab="providers"]').click(); return true; })()`);
      await fx.waitForEval(`document.querySelectorAll('#providersList .prov-vision select').length === 3 ? 1 : null`, 200);
      return fx.evaluate(`[...document.querySelectorAll('#providersList .prov-card')].map(card => { card.querySelector('.prov-cap').open = true; const box = card.querySelector('.prov-vision'); return [card.querySelector('.prov-id').textContent, box.querySelector('select').value, box.querySelector('p').textContent]; })`);
    };
    const first = await open(), of = id => first.find(row => row[0] === id) || [];
    ok(of('fake')[1] === 'auto' && /还不知道 fake-model 能不能看图/.test(of('fake')[2]), 'a model that nobody knows: ' + JSON.stringify(of('fake')));
    ok(of('known')[1] === 'auto' && /gpt-4o 能看图，从名字认出来的。/.test(of('known')[2]), 'vision:false of 3.4 is nobody\'s choice: ' + JSON.stringify(of('known')));
    ok(of('ticked')[1] === 'on' && of('ticked')[2] === '', 'a tick of 3.4 stays: ' + JSON.stringify(of('ticked')));
    const pick = (id, value) => fx.evaluate(`(() => { const card = [...document.querySelectorAll('#providersList .prov-card')].find(one => one.querySelector('.prov-id').textContent === '${id}'), sel = card.querySelector('.prov-vision select'); sel.value = '${value}'; sel.dispatchEvent(new Event('change', { bubbles: true })); document.getElementById('saveConfigBtn').click(); return card.querySelector('.prov-vision p').textContent; })()`);
    const stored = id => JSON.parse(fs.readFileSync(path.join(fx.home, 'config.json'), 'utf8')).providers.find(p => p.id === id), until = async (id, test) => { for (let i = 0; i < 80; i++) { try { if (test(stored(id))) return true; } catch { /* being written */ } await sleep(100); } return false; };
    ok(await pick('known', 'off') === '' && await until('known', p => p.visionOff === true && p.vision === false), 'a no is stored: ' + JSON.stringify(stored('known')));
    ok(!('visionNow' in stored('known')) && !('visionBy' in stored('known')), 'and nothing that Ruyi found out itself');
    await fx.reload(); const again = await open();
    ok(again.find(row => row[0] === 'known')[1] === 'off', 'after a reload it is still a no: ' + JSON.stringify(again.find(row => row[0] === 'known')));
    await pick('known', 'auto'); ok(await until('known', p => !p.visionOff && p.vision === false), 'taken back');
    const saved = () => fx.waitForEval(`document.getElementById('providersSaveBar').dataset.dirty === 'false' ? 1 : null`, 200); await saved();   // the page draws its cards again after a save
    // The other model of the same service: the answer changes with the model.
    const note = await fx.evaluate(`(() => { const card = [...document.querySelectorAll('#providersList .prov-card')].find(one => one.querySelector('.prov-id').textContent === 'known'), models = [...card.querySelectorAll('select')].find(one => !one.closest('.prov-cap') && [...one.options].some(o => o.value === 'glm-4.6'));
      models.value = 'glm-4.6'; models.dispatchEvent(new Event('change', { bubbles: true })); const text = card.querySelector('.prov-vision p').textContent; document.getElementById('saveConfigBtn').click(); return text; })()`);
    ok(!/gpt-4o/.test(note) && /自动识别按模型来/.test(note), 'what was found out about the one is not said of the other: ' + note.slice(0, 40)); ok(await until('known', p => p.model === 'glm-4.6'), 'the other model is stored'); await saved();
    await fx.reload(); const changed = (await open()).find(row => row[0] === 'known'); ok(/glm-4.6 看不了图，从名字认出来的。/.test(changed[2]), changed[2].slice(0, 40));

    // A picture for a model that nobody knows.
    const events = await fx.evaluate(`(async () => {
      const { api } = await import('/js/net.js');
      const up = await api('/api/upload', { method: 'POST', body: JSON.stringify({ name: 'plan.png', data: '${PNG}' }) }).catch(error => ({ error: String(error) }));
      return up;
    })()`);
    ok(events?.ok && events.file?.ocrBy === 'nobody', 'uploaded; the words are read at once, because nobody knows whether this model sees (here nothing can read them): ' + JSON.stringify(events).slice(0, 160));
    const made = await fx.request('POST', '/api/sessions', { title: 'plan', cwd: fx.work });
    const sid = made.json.session.id, turn = await fx.request('POST', '/api/chat/stream', { sessionId: sid, message: 'What is on it?', cwd: fx.work, attachments: [events.file] });
    ok(asked.join() === 'true,false', 'sent with the picture, then without: ' + asked.join()); ok(/这个模型看不了图/.test(turn.text) && /I read the words/.test(turn.text), 'the answer came, with one line about it');
    ok(/图片本身已经发给「Fake」/.test(turn.text) && !('visionWasOff' in stored('fake')), 'these settings are of an older Ruyi, where only the words went there: the answer says that now the picture did, and it is noted that this was said');
    await fx.reload(); await open(); const now = await fx.evaluate(`document.querySelector('#providersList .prov-vision p').textContent`);
    ok(/fake-model 看不了图，服务拒收过。/.test(now), now.slice(0, 80));
  } catch (error) { t.fail(error.stack || String(error)); }
  finally { if (fx) await fx.close(); if (fake) await fake.close(); t.done(); }
})();
