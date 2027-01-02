#!/usr/bin/env node
'use strict';
require('./lib/self-isolate-home.js');
// Existing choices survive a reload. Automatic mode follows the selected model and retries a rejected picture as text.
const fs = require('node:fs'), path = require('node:path');
const { startBrowserFixture } = require('./lib/browser-fixture');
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
    fx = await startBrowserFixture({ ok, prefix: 'ruyi-vision-choice-', config: { newLook: false, desktopMcp: { enabled: false, autodetect: false }, providers: [
      { ...own, id: 'fake', label: 'Fake', model: 'fake-model', models: [{ id: 'fake-model' }] }, { ...own, id: 'known', label: 'Known', model: 'gpt-4o', models: [{ id: 'gpt-4o' }, { id: 'glm-4.6' }], vision: false },
      { ...own, id: 'ticked', label: 'Ticked', model: 'glm-4.6', models: [{ id: 'glm-4.6' }], vision: true }] } });
    const open = async () => {
      await fx.evaluate(`(() => { document.getElementById('appGearBtn').click(); document.getElementById('openSettingsBtn').click(); document.querySelector('#settingsTabs button[data-stab="providers"]').click(); return true; })()`);
      await fx.waitForEval(`document.querySelectorAll('#providersList .prov-vision select').length === 3 ? 1 : null`, 200);
      return fx.evaluate(`[...document.querySelectorAll('#providersList .prov-card')].map(card => { card.querySelector('.prov-cap').open = true; const box = card.querySelector('.prov-vision'); return [card.querySelector('.prov-id').textContent, box.querySelector('select').value, box.querySelector('p').textContent]; })`);
    };
    const first = await open(), of = id => first.find(row => row[0] === id) || [];
    ok(of('fake')[1] === 'off' && /不向这家服务发送图片/.test(of('fake')[2]), 'a saved service with no choice stays text only');
    ok(of('known')[1] === 'off', 'a stored false stays off even for gpt-4o');
    ok(of('ticked')[1] === 'on' && of('ticked')[2] === '', 'a stored true stays enabled');
    const edit = (id, value) => fx.evaluate(`(() => { const card = [...document.querySelectorAll('#providersList .prov-card')].find(one => one.querySelector('.prov-id').textContent === '${id}'), sel = card.querySelector('.prov-vision select'); sel.value = '${value}'; sel.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
    const save = async () => {
      await fx.evaluate(`document.getElementById('saveConfigBtn').click()`);
      await saved();
    };
    const pick = async (id, value) => {
      await edit(id, value);
      await save();
      const provider = stored(id);
      ok(value === 'auto' ? !('vision' in provider) : provider.vision === (value === 'on'), id + ' saved as ' + value);
      ok(!('visionNow' in provider) && !('visionBy' in provider), 'inferred answers are not stored as settings');
    };
    const stored = id => JSON.parse(fs.readFileSync(path.join(fx.home, 'config.json'), 'utf8')).providers.find(p => p.id === id);
    const saved = () => fx.waitForEval(`document.getElementById('providersSaveBar').dataset.dirty === 'false' ? 1 : null`, 200);
    await edit('ticked', 'auto');
    const providers = (await fx.request('GET', '/api/status')).json.config.providers;
    providers.find(p => p.id === 'ticked').vision = false;
    await fx.request('POST', '/api/config', { providers });
    ok(stored('ticked').vision === false, 'Disabled saved while the Automatic draft is open');
    await save();
    ok(stored('ticked').vision === false, 'saving the older draft preserves Disabled');
    await pick('known', 'auto');
    await fx.reload(); const automatic = (await open()).find(row => row[0] === 'known');
    ok(automatic[1] === 'auto' && /gpt-4o 应该能看图/.test(automatic[2]), 'known model recognized by name');
    await pick('known', 'off');
    await fx.reload(); const again = await open();
    ok(again.find(row => row[0] === 'known')[1] === 'off', 'disabled survives reload');
    await pick('known', 'auto');
    // Another window switches the same service to Disabled while this card shows Automatic: what is chosen here counts.
    const theirs = (await fx.request('GET', '/api/status')).json.config.providers;
    theirs.find(p => p.id === 'known').vision = false;
    await fx.request('POST', '/api/config', { providers: theirs });
    await edit('known', 'on'); await save();
    ok(stored('known').vision === true, 'Enabled chosen here is not taken for an old card by the Disabled of another window');
    await pick('known', 'auto');
    // The other model of the same service: the answer changes with the model.
    const note = await fx.evaluate(`(() => { const card = [...document.querySelectorAll('#providersList .prov-card')].find(one => one.querySelector('.prov-id').textContent === 'known'), models = [...card.querySelectorAll('select')].find(one => !one.closest('.prov-cap') && [...one.options].some(o => o.value === 'glm-4.6'));
      models.value = 'glm-4.6'; models.dispatchEvent(new Event('change', { bubbles: true })); const text = card.querySelector('.prov-vision p').textContent; document.getElementById('saveConfigBtn').click(); return text; })()`);
    ok(!/gpt-4o/.test(note) && /自动识别/.test(note), 'the old hint disappears when the model changes');
    await saved(); ok(stored('known').model === 'glm-4.6', 'the other model is stored');
    await fx.reload(); const changed = (await open()).find(row => row[0] === 'known');
    ok(/glm-4.6 应该看不了图/.test(changed[2]), changed[2].slice(0, 40));
    await pick('fake', 'auto');
    await fx.reload(); const unknown = (await open()).find(row => row[0] === 'fake');
    ok(unknown[1] === 'auto' && /还不知道 fake-model 能不能看图/.test(unknown[2]), 'unknown model in automatic mode');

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
    await fx.reload(); await open(); const now = await fx.evaluate(`document.querySelector('#providersList .prov-vision p').textContent`);
    ok(/服务说 fake-model 不支持图片/.test(now), now.slice(0, 80));
  } catch (error) { t.fail(error.stack || String(error)); }
  finally { if (fx) await fx.close(); if (fake) await fake.close(); t.done(); }
})();
