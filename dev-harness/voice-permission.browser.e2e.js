#!/usr/bin/env node
'use strict';
require('./lib/self-isolate-home.js');
// What a person sees when a thread wants to speak lines with the voices of this computer: a plain sentence and the lines, no
// machine name, no warning about an undo that is not needed. Then the names in the settings. In both languages.
// RUYI_SHOT_DIR=<folder> keeps pictures of the dialog.
const fs = require('node:fs'), path = require('node:path');
const { startBrowserFixture } = require('./lib/browser-fixture');
const { createRunner } = require('./lib/harness');
const t = createRunner('VOICE PERMISSION BROWSER'), { ok } = t;
process.env.RUYI_BUNDLED_COMPONENTS = path.join(__dirname, '..', 'ruyi-workbench', 'components');
process.env.RUYI_VOICE_HELPER = path.join(__dirname, 'lib', 'fake-speech-helper.js');

const TEXT = {
  'zh-CN': { verb: /配音/, plain: '用本机声音念 2 句台词，存成音频文件。不改动项目里的文件。', allow: '允许', name: '本地配音 · 1.0.0' },
  // Somebody else's program whose id becomes the same tool name. It gets no friendly words.
  foreign: { locale: 'zh-CN', connector: { id: 'toolbox_voice', label: 'other', command: process.execPath, args: [path.join(__dirname, '..', 'ruyi-workbench', 'components', 'voice', 'server.js')], enabled: true } },
  'en-US': { verb: /Voice-over/, plain: 'Speak 2 lines with the voices of this computer and save them as sound files. Files in your project stay unchanged.', allow: 'Allow', name: 'Local voice · 1.0.0' },
};
// The list follows the dialog a moment later.
async function waiting(fx) {
  for (let i = 0; i < 100; i++) {
    const found = (await fx.request('GET', '/api/interventions'))?.json?.pending?.find(p => p.toolName === 'toolbox_voice__voice_generate');
    if (found) return found;
    await new Promise(r => setTimeout(r, 100));
  }
  throw new Error('no waiting request');
}
(async () => {
  for (const [label, expected] of Object.entries(TEXT)) {
    const locale = expected.locale || label;
    let fx = null;
    try {
      fx = await startBrowserFixture({ ok, prefix: 'ruyi-voice-perm-', config: { locale, permissionMode: 'default', uiMode: 'simple', privacyModeV1: 'off', desktopMcp: { enabled: false, autodetect: false }, ...(expected.connector ? { externalMcpServers: [expected.connector] } : {}) },
        provider: async ctx => {
          if (!ctx.answered) { ctx.toolCall('toolbox_voice__voice_generate', { lines: [{ speaker: '小雨', text: '请把车门关上。' }, { speaker: '老康', text: '好的。' }] }); return; }
          ctx.text('done'); ctx.stop();
        } });
      await fx.evaluate(`(document.querySelector('#lensSeg [data-lens="classic"]') || { click() {} }).click(), true`);
      await fx.waitForEval(`document.documentElement.getAttribute('data-shell-mode') === 'classic' ? 1 : null`);
      await fx.evaluate(`(document.getElementById('newSessionBtn') || { click() {} }).click(), true`);
      await fx.waitForEval(`document.getElementById('promptInput') && !document.getElementById('promptInput').disabled ? 1 : null`);
      await fx.evaluate(`(() => { const i = document.getElementById('promptInput'); i.focus(); i.value = '给这两句台词配音 voice-over'; i.dispatchEvent(new Event('input', { bubbles: true })); document.getElementById('sendBtn').click(); return true; })()`);
      const modal = await fx.waitForEval(`(() => {
        const m = document.querySelector('.modal-backdrop.permission-modal'); if (!m) return null;
        const copy = m.cloneNode(true); copy.querySelector('details.perm-tech')?.remove();
        const pick = s => (m.querySelector(s) || {}).textContent || '';
        return { verb: pick('.perm-verb'), plain: pick('.perm-plain'), preview: pick('.perm-preview'), undo: pick('.perm-revert'), badge: pick('.perm-tier'), outside: copy.textContent, tech: pick('details.perm-tech') };
      })()`, 300);
      if (expected.connector) {
        ok(!!modal && modal.verb === 'toolbox_voice__voice_generate' && modal.plain === '' && /执行/.test(modal.badge) && /无法自动撤销/.test(modal.undo), 'another program under this name keeps its own name, the badge and the undo warning: ' + JSON.stringify(modal && [modal.verb, modal.plain, modal.badge, modal.undo]));
        ok((await waiting(fx))?.ownFolder === undefined, 'the list of waiting requests says the same');
        continue;
      }
      ok((await waiting(fx))?.ownFolder === true, locale + ': the list of waiting requests knows it, too');
      ok(!!modal && expected.verb.test(modal.verb) && modal.plain === expected.plain, locale + ': the dialog says what will happen: ' + JSON.stringify(modal && [modal.verb, modal.plain]));
      ok(!!modal && modal.preview === '小雨: 请把车门关上。\n老康: 好的。', locale + ': and shows the lines: ' + JSON.stringify(modal && modal.preview));
      ok(!!modal && modal.undo === '' && modal.badge === '' && !/toolbox_|voice_generate/.test(modal.outside) && /voice_generate/.test(modal.tech), locale + ': no undo warning, no badge "Edit", the machine name only in the details');
      if (process.env.RUYI_SHOT_DIR) fs.writeFileSync(path.join(process.env.RUYI_SHOT_DIR, 'voice-permission-' + locale + '.png'), Buffer.from((await fx.cdp.send('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
      await new Promise(resolve => setTimeout(resolve, 700));   // a press in the first 600 ms does not count (prompt-press.js)
      await fx.evaluate(`[...document.querySelectorAll('.modal-backdrop.permission-modal button')].find(b => b.textContent.trim() === ${JSON.stringify(expected.allow)}).click(), true`);
      const card = await fx.waitForEval(`(() => { const verb = [...document.querySelectorAll('.tc-verb')].map(n => n.textContent).find(x => ${expected.verb}.test(x)); return verb && !document.querySelector('.modal-backdrop.permission-modal') ? verb : null; })()`, 300);
      ok(!!card, locale + ': the tool card has the same name: ' + JSON.stringify(card));
      const jobs = path.join(fx.home + '-components', 'voice', 'studio', 'jobs');
      for (let i = 0; i < 200 && !(fs.existsSync(jobs) && fs.readdirSync(jobs).some(id => fs.existsSync(path.join(jobs, id, 'out', 'speech.wav')))); i++) await new Promise(r => setTimeout(r, 100));
      ok(fs.existsSync(jobs) && fs.readdirSync(jobs).some(id => fs.existsSync(path.join(jobs, id, 'out', 'speech.wav'))), locale + ': after the yes the voice is made');
      const names = await fx.evaluate(`import('/js/i18n.js').then(m => (window.state.status.toolbox.components || []).map(c => m.ownName(c) + ' · ' + c.version))`);
      ok(JSON.stringify(names) === JSON.stringify([expected.name]), locale + ': one language in the name: ' + JSON.stringify(names));
      // The settings row names the folder of what was made and opens it.
      await fx.evaluate(`document.getElementById('openSettingsBtn').click(), true`);
      const row = await fx.waitForEval(`(() => { document.querySelectorAll('#settingsTabs .settings-nav-group').forEach(g => g.classList.add('is-open')); [...document.querySelectorAll('#settingsTabs button[data-stab]')].find(b => /toolbox/.test(b.dataset.stab))?.click(); const line = document.querySelector('.toolbox-folder'); return line && line.getClientRects().length ? { text: line.textContent, button: line.querySelector('button')?.textContent } : null; })()`, 150);
      if (process.env.RUYI_SHOT_DIR) fs.writeFileSync(path.join(process.env.RUYI_SHOT_DIR, 'voice-folder-' + locale + '.png'), Buffer.from((await fx.cdp.send('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
      ok(!!row && row.text.includes(path.join(fx.home + '-components', 'voice')) && row.button === (locale === 'en-US' ? 'Open folder' : '打开文件夹'), locale + ': the settings name the folder and have a button: ' + JSON.stringify(row));
      ok(fx.exceptions.length === 0, locale + ': no uncaught exception ' + JSON.stringify(fx.exceptions));
    } catch (error) { ok(false, locale + ' unexpected: ' + (error && error.stack || error)); }
    finally { if (fx) await fx.close(); }
  }
  t.done({ exit: true });
})();
