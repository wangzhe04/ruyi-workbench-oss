#!/usr/bin/env node
'use strict';
// The page "Backup and restore" in a real browser on a real server: a user makes a backup, looks at it, restores it,
// and reads in plain words what happened and what went wrong.
require('./lib/self-isolate-home.js');
const fs = require('node:fs'), path = require('node:path');
const { startBrowserFixture } = require('./lib/browser-fixture'), { createRunner } = require('./lib/harness');
const t = createRunner('DATA BACKUP BROWSER'), { ok } = t, PASSWORD = '合成口令 only 2026';
(async () => {
  let fx; const shots = process.env.RUYI_SHOT_DIR;
  try {
    fx = await startBrowserFixture({ ok, prefix: 'ruyi-data-backup-', width: 1280, height: 1000, config: { locale: 'zh-CN', stewardEnabledV1: false } });
    const shot = async name => { if (!shots) return; const picture = await fx.cdp.send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(shots, name + '.png'), Buffer.from(picture.data, 'base64')); };
    const set = (id, value) => fx.evaluate(`(()=>{const e=document.getElementById(${JSON.stringify(id)});e.value=${JSON.stringify(value)};e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}));return true;})()`);
    const click = id => fx.evaluate(`(()=>{const e=document.getElementById(${JSON.stringify(id)});if(e.disabled)return false;e.scrollIntoView({block:'center'});e.click();return true;})()`);
    const text = id => fx.evaluate(`document.getElementById(${JSON.stringify(id)}).textContent`), seen = id => fx.evaluate(`document.getElementById(${JSON.stringify(id)}).getClientRects().length>0`);
    const until = (id, pattern, attempts = 300) => fx.waitForEval(`(()=>{const e=document.getElementById(${JSON.stringify(id)});return ${pattern}.test(e.textContent)?e.textContent:null;})()`, attempts);
    await fx.evaluate(`document.getElementById('openSettingsBtn').click();document.querySelector('#settingsTabs [data-stab="security"]').click();true`);
    ok(!!await fx.waitForEval(`document.getElementById('dataBackupGo')&&document.getElementById('dataBackupDirectory').value?true:null`), 'A1 the page is there and suggests a folder');
    ok(!await seen('workDataSettings') && await seen('dataBackupMake') && await seen('dataBackupRestore'), 'A2 the old panel is hidden for normal data');
    ok((await text('dataBackupPlainWarning')).includes('模型密钥') && await seen('dataBackupPlainWarning'), 'A3 it says that a backup without password can be read by anyone, model keys included');
    ok(!/\[[\w.]+\]|undefined|NaN/.test(await text('dataBackupSettings')), 'A4 every text is translated');
    await fx.evaluate(`document.getElementById('dataBackupSettings').scrollIntoView();true`); await shot('1-page');
    const out = path.join(fx.root, '备份 文件夹'); await set('dataBackupDirectory', out); await click('dataBackupLook'); ok(!!await until('dataBackupLeftOut', '/会备份 \\d/') && !/[{}]/.test(await text('dataBackupLeftOut')), 'B1 it shows what will be saved: ' + (await text('dataBackupLeftOut')).slice(0, 120));
    await set('dataBackupPassword', PASSWORD); await set('dataBackupPasswordAgain', 'anders'); ok(await fx.evaluate(`document.getElementById('dataBackupGo').disabled`), 'B2 two different passwords cannot be sent'); await set('dataBackupPasswordAgain', PASSWORD);
    ok(await click('dataBackupGo'), 'B3 the backup starts'); const done = await until('dataBackupProgress', '/备份完成并核对过/'); ok(!!done, 'B4 it ends with file, size and time: ' + String(done).slice(0, 160)); await shot('2-done');
    ok(await fx.evaluate(`document.getElementById('dataBackupPassword').value===''`), 'B5 the password does not stay in the page');
    const file = fs.readdirSync(out).map(name => path.join(out, name)); ok(file.length === 1 && file[0].endsWith('.ruyi-backup'), 'B6 exactly one finished file is in the folder');
    await set('dataBackupFile', file[0]); ok(!!await until('dataBackupFacts', '/有口令/'), 'C1 a backup with password asks for it');
    await set('dataBackupFilePassword', 'falsches Kennwort'); await set('dataBackupTarget', path.join(fx.root, '恢复')); await click('dataBackupRestoreGo'); ok(!!await until('dataBackupProgress', '/口令不对/'), 'C2 a wrong password is named in plain words'); await shot('3-wrong');
    await set('dataBackupFilePassword', PASSWORD); await click('dataBackupInspect'); ok(!!await until('dataBackupFacts', '/备份，来自/'), 'C3 the facts of the backup: ' + (await text('dataBackupFacts')).slice(0, 120));
    await click('dataBackupRestoreGo'); const back = await until('dataBackupProgress', '/已恢复到/'); ok(!!back && fs.existsSync(path.join(fx.root, '恢复', 'config.json')), 'C4 restored, and the page says that the present data is still in use'); ok(/RUYI_HOME/.test(String(back)), 'C5 with a fixed place it names the variable to change'); await shot('4-restored');
    await click('dataBackupRestoreGo'); await set('dataBackupFilePassword', PASSWORD); await click('dataBackupRestoreGo'); ok(!!await until('dataBackupProgress', '/已经有内容/'), 'C6 a folder with content is refused in plain words');
    await fx.evaluate(`(async()=>{const m=await import('/js/i18n.js');await m.setLocale('en-US');m.applyTranslations(document);const p=await import('/js/data-backup-settings.js');await p.mountDataBackupSettings().refresh();return true;})()`); const english = await text('dataBackupSettings'); ok(/Backup and restore/.test(english) && !/[\u4e00-\u9fff]/.test(english.replaceAll(fx.root, '').replace(/备份 文件夹|恢复|如意备份/g, '')), 'D1 the page is complete in English'); await shot('5-english');
    // Every code has words of its own in both languages, and none leaves a gap where a value belongs.
    const gaps = await fx.evaluate(`(async()=>{const s=await fetch('/js/api-error-i18n.js').then(r=>r.text()),codes=[...new Set(s.match(/'(?:data_backup|converter)\\.[a-z_]+'/g))].map(c=>c.slice(1,-1)),m=await import('/js/data-backup-settings.js');return {n:codes.length,bad:codes.filter(c=>{const x=m.dataBackupErrorText({code:c,params:{files:['a'],blockers:[{kind:'turns',count:1}],count:1,path:'p',name:'n',required:1,available:1}});return !x||/[{}]|\\[|undefined/.test(x);})};})()`); ok(gaps.n > 60 && !gaps.bad.length, 'D2 every failure has its words: ' + JSON.stringify(gaps));
    await fx.cdp.send('Emulation.setDeviceMetricsOverride', { width: 420, height: 900, deviceScaleFactor: 1, mobile: false }); ok(await fx.evaluate(`(()=>{const p=document.getElementById('dataBackupSettings');return p.scrollWidth<=p.clientWidth+1;})()`), 'D3 nothing is cut off in a narrow window'); await shot('6-narrow');
  } catch (error) { t.fail('fatal: ' + (error?.stack || error)); } finally { if (fx) await fx.close(); }
  t.done({ exit: true });
})();
