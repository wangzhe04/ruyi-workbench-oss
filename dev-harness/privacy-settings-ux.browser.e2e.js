#!/usr/bin/env node
'use strict';
require('./lib/self-isolate-home.js');
// 3.1 发布前 · 设置 → 权限与安全 → 隐私的两处用户可见缺陷（真浏览器、真服务、真页面模块；不调用付费模型）。
//
// ① 页脚归属：「权限与安全」页里隐私只是第一段。修前不管滚到工作数据还是权限各段，页脚都是「保存隐私设置」、
//    没有「关闭」。现在：隐私段占着视野 → 隐私保存条；滚走 → 普通页脚（状态、提示、关闭）；隐私草稿没存时
//    保存条留着，但待办行要说「上方隐私设置有未保存的更改」；刚结束的保存回执留到用户滚走为止。
// ② 「试一段文字」：修前样本里印内部代号 [[RUYI_PVT:<类别>:<hex>]]、命中行印字符区间、类别码与规则编号，
//    草稿就是已保存设置时也说「规则尚未保存」。现在：代号换成「«已保护：邮箱»」，命中按类别计数，
//    技术细节折叠；「尚未保存」只给草稿。
//
// 纯函数（mask 拆段、计数、四个状态键）由 dev-harness/unit/privacy-settings-trial.test.js 钉；这里钉接线与版面。
const fs = require('node:fs'), path = require('node:path');
const { startBrowserFixture } = require('./lib/browser-fixture');
const { createRunner } = require('./lib/harness');

const runner = createRunner('PRIVACY SETTINGS UX BROWSER'), { ok } = runner;
const LOCALES = path.join(__dirname, '..', 'ruyi-workbench', 'app', 'public', 'locales');
const zh = JSON.parse(fs.readFileSync(path.join(LOCALES, 'zh-CN.json'), 'utf8'));
const en = JSON.parse(fs.readFileSync(path.join(LOCALES, 'en-US.json'), 'utf8'));
const fill = (text, params) => Object.entries(params).reduce((value, [key, v]) => value.replaceAll('{{' + key + '}}', String(v)), text);
const CATEGORY_CODES = /\b(?:INTERNAL|CREDENTIAL|EMAIL|PHONE|IDENTITY|PAYMENT|PATH)\b/;
const SAMPLE_EMAIL = 'demo.person@example.test';

// 页面里的现量：保存条与普通页脚各自看不看得见、隐私段是否还占着视野（与产品同一条三分之一线，只用来确认滚动真的到位）。
const PROBE = `window.__privacyFooter = () => {
  const foot = document.querySelector('#settingsModal .modal-foot'), bar = document.getElementById('privacySavebar');
  const body = document.getElementById('settingsBody'), host = document.getElementById('privacySettings'), pending = document.getElementById('privacyPending');
  const shown = node => !!node && node.getClientRects().length > 0 && getComputedStyle(node).visibility !== 'hidden';
  const view = body.getBoundingClientRect(), box = host.getBoundingClientRect(), top = view.top + body.clientTop;
  return { privacy: shown(bar), active: foot.classList.contains('privacy-footer-active'), close: shown(foot.querySelector('[data-close-modal]')),
    status: shown(foot.querySelector('.settings-foot-status')), save: shown(document.getElementById('privacySave')), context: bar.dataset.context || '',
    pending: pending.textContent, dirty: pending.dataset.dirty, operation: document.getElementById('privacyStatus').textContent,
    inView: box.top < top + body.clientHeight && box.bottom > top + body.clientHeight / 3, scrollTop: Math.round(body.scrollTop) };
}; true`;

(async () => {
  let fx;
  try {
    fx = await startBrowserFixture({ ok, prefix: 'ruyi-privacy-settings-ux-', width: 1280, height: 720,
      config: { newLook: false, stewardEnabledV1: false, schedulerEnabledV1: false, importAgentInstructions: false } });
    const footer = async (predicate, attempts = 250) => {
      const state = await fx.waitForEval(`(() => { const s = window.__privacyFooter(); return (${predicate}) ? s : null; })()`, attempts);
      return state || { missed: true, last: await fx.evaluate('window.__privacyFooter()') };
    };
    const scrollToSection = id => fx.evaluate(`(() => { const body = document.getElementById('settingsBody'), node = document.getElementById(${JSON.stringify(id)});
      body.scrollTop += node.getBoundingClientRect().top - body.getBoundingClientRect().top; return Math.round(body.scrollTop); })()`);
    const scrollTop = () => fx.evaluate(`(() => { document.getElementById('settingsBody').scrollTop = 0; return true; })()`);
    const click = id => fx.evaluate(`(() => { document.getElementById(${JSON.stringify(id)}).click(); return true; })()`);
    const trialIdle = () => fx.waitForEval(`!document.getElementById('privacyTestRules').disabled ? 1 : null`);

    await fx.evaluate(PROBE);
    await fx.evaluate(`document.getElementById('openSettingsBtn').click(); document.querySelector('#settingsTabs [data-stab="security"]').click(); true`);
    ok(!!await fx.waitForEval(`(() => { const mode = document.getElementById('privacyMode'); return mode && !mode.disabled && !document.getElementById('privacyTestRules').disabled
      && document.getElementById('stab-security').classList.contains('active') && document.getElementById('privacyPending').dataset.dirty === 'false' ? 1 : null; })()`), 'L0 the security tab loads the saved privacy settings');

    /* ── ① 页脚随滚动换人 ── */
    let state = await footer(`s.inView && s.privacy && s.active && s.save && !s.close && !s.status && s.context === 'section'`);
    ok(!state.missed, 'F1 with the privacy section in view the footer is the privacy save bar (no Close) ' + JSON.stringify(state));
    const workDataAt = await scrollToSection('dataBackupSettings');
    state = await footer(`!s.inView && !s.privacy && !s.active && !s.save && s.close && s.status`);
    ok(workDataAt > 0 && !state.missed, `F2 scrolled to backup and restore (scrollTop ${workDataAt}) the normal footer returns: status, hint and Close, no privacy save ` + JSON.stringify(state));
    const permissionAt = await scrollToSection('cfgStewardGroupPermission');
    state = await footer(`!s.inView && !s.privacy && !s.active && s.close && s.status`);
    ok(permissionAt > workDataAt && !state.missed, `F3 scrolled to the permission sections (scrollTop ${permissionAt}) the footer stays normal ` + JSON.stringify(state));
    await scrollTop();
    state = await footer(`s.inView && s.privacy && s.active && !s.close && s.context === 'section' && s.pending === ${JSON.stringify(zh['privacy.noPending'])}`);
    ok(!state.missed, 'F4 scrolling back to privacy restores its save bar ' + JSON.stringify(state));

    /* ── ② 试验结果：草稿等于已保存设置时不说「尚未保存」 ── */
    await fx.evaluate(`(() => { document.getElementById('privacyTrial').open = true; document.getElementById('privacyTrialExample').value = 'personal'; document.getElementById('privacyFillExample').click(); return true; })()`);
    ok(!!await fx.waitForEval(`!document.getElementById('privacyTestRules').disabled && document.getElementById('privacyRuleSample').value.includes(${JSON.stringify(SAMPLE_EMAIL)}) ? 1 : null`), 'T0 the built-in personal sample fills the playground');
    await click('privacyTestRules');
    const savedOff = await fx.waitForEval(`(() => { if (document.getElementById('privacyTestRules').disabled) return null; const status = document.getElementById('privacyStatus').textContent;
      return status === ${JSON.stringify(zh['privacy.noMatchesSaved'])} ? { status, output: document.getElementById('privacyRuleOutput').textContent, masks: document.querySelectorAll('#privacyRuleOutput .privacy-mask').length,
        technical: document.getElementById('privacyTrialTechnical').hidden, dirty: document.getElementById('privacyPending').dataset.dirty } : null; })()`);
    ok(!!savedOff && !savedOff.status.includes('尚未保存') && savedOff.dirty === 'false' && savedOff.output.includes(SAMPLE_EMAIL) && savedOff.masks === 0 && savedOff.technical,
      'T1 testing the saved (off) settings says it used the saved settings, never that rules are unsaved ' + JSON.stringify(savedOff));

    /* ── ② 草稿命中：人话标签、按类别计数、技术细节折叠 ── */
    await click('privacyLevel-enhanced'); await click('privacyTestRules');
    const draft = await fx.waitForEval(`(() => { if (document.getElementById('privacyTestRules').disabled) return null; const status = document.getElementById('privacyStatus').textContent;
      if (status !== ${JSON.stringify(zh['privacy.tested'])}) return null; const technical = document.getElementById('privacyTrialTechnical');
      return { status, output: document.getElementById('privacyRuleOutput').textContent, masks: [...document.querySelectorAll('#privacyRuleOutput .privacy-mask')].map(node => node.textContent),
        hits: [...document.querySelectorAll('#privacyRuleHits li')].map(node => node.textContent), technicalHidden: technical.hidden, technicalOpen: technical.open,
        technicalRows: [...document.querySelectorAll('#privacyRuleTechnical li')].map(node => node.textContent),
        visible: document.getElementById('privacyTrial').innerText + '\\n' + document.getElementById('privacySavebar').innerText, dirty: document.getElementById('privacyPending').dataset.dirty }; })()`);
    const emailMask = fill(zh['privacy.masked'], { category: zh['privacy.category.EMAIL'] });
    ok(!!draft && draft.status.includes('尚未保存') && draft.dirty === 'true', 'T2 testing a changed draft still says the rules are not saved yet ' + JSON.stringify(draft && draft.status));
    ok(!!draft && draft.masks.includes(emailMask) && draft.output.includes(emailMask) && !draft.output.includes('[[RUYI_PVT') && !draft.output.includes(SAMPLE_EMAIL) && draft.output.includes(zh['privacy.sampleText.personal'].split('\n').at(-1)),
      `T3 the protected sample shows ${emailMask} instead of the internal placeholder or the original value ` + JSON.stringify(draft && draft.output));
    ok(!!draft && draft.hits.some(text => text.startsWith(zh['privacy.category.EMAIL'] + '：')) && draft.hits.every(text => !CATEGORY_CODES.test(text) && !/\d+–\d+/.test(text)),
      'T4 hits are counted per readable category without offsets or category codes ' + JSON.stringify(draft && draft.hits));
    const ruleIds = draft ? [...new Set(draft.technicalRows.flatMap(row => row.split(' · ').at(-1).split(', ')).filter(id => id && id !== '?'))] : [];
    ok(!!draft && !draft.technicalHidden && !draft.technicalOpen && draft.technicalRows.some(row => row.includes(' · EMAIL · ')) && ruleIds.length > 0,
      'T5 offsets, category codes and rule ids live only in a collapsed technical-details fold ' + JSON.stringify(draft && draft.technicalRows));
    ok(!!draft && !draft.visible.includes('[[RUYI_PVT') && !CATEGORY_CODES.test(draft.visible) && !/\d+–\d+/.test(draft.visible) && ruleIds.every(id => !draft.visible.includes(id)),
      'T6 nothing visible in the trial or footer shows placeholders, offsets, category codes or rule ids ' + JSON.stringify(ruleIds));
    await fx.evaluate(`document.getElementById('privacyTrialTechnical').open = true; true`);
    ok(await fx.evaluate(`(() => { const text = document.getElementById('privacyTrialTechnical').innerText; return ${JSON.stringify(ruleIds)}.every(id => text.includes(id)) && text.includes('EMAIL'); })()`),
      'T7 opening technical details still offers the rule ids for troubleshooting');
    await click('privacyTestRules');
    ok(!!await fx.waitForEval(`(() => { const details = document.getElementById('privacyTrialTechnical');
      return !document.getElementById('privacyTestRules').disabled && !details.hidden && !details.open ? 1 : null; })()`),
      'T7b a new trial keeps its rule IDs folded even after the preceding trial was expanded');
    await fx.evaluate(`import('/js/i18n.js').then(m => m.setLocale('en-US')).then(() => true)`);
    const englishMask = fill(en['privacy.masked'], { category: en['privacy.category.EMAIL'] });
    ok(!!await fx.waitForEval(`(() => { const masks = [...document.querySelectorAll('#privacyRuleOutput .privacy-mask')].map(node => node.textContent), hits = [...document.querySelectorAll('#privacyRuleHits li')].map(node => node.textContent);
      return masks.includes(${JSON.stringify(englishMask)}) && hits.some(text => text.startsWith(${JSON.stringify(en['privacy.category.EMAIL'] + ': ')})) && !document.getElementById('privacyRuleOutput').textContent.includes('[[RUYI_PVT') ? 1 : null; })()`),
      `T8 switching language re-renders the same result as ${englishMask} without a new request`);
    ok(await fx.evaluate(`document.getElementById('privacyStatus').textContent === ${JSON.stringify(en['privacy.tested'])} &&
      document.getElementById('privacyRuleVersion').textContent.startsWith(${JSON.stringify(en['privacy.trialVersion'])})`),
      'T8b locale changes also translate the active trial status and version');
    await fx.evaluate(`import('/js/i18n.js').then(m => m.setLocale('zh-CN')).then(() => true)`);
    ok(!!await fx.waitForEval(`[...document.querySelectorAll('#privacyRuleOutput .privacy-mask')].some(node => node.textContent === ${JSON.stringify(emailMask)}) ? 1 : null`), 'T9 switching back restores the Chinese labels');

    /* ── ① 草稿没存：滚走后保存条留着，但说清改动在上方 ── */
    const levelLabel = zh['privacy.level.enhanced'];
    const awayAt = await scrollToSection('cfgStewardGroupPermission');
    state = await footer(`!s.inView && s.privacy && s.active && s.save && !s.close && s.context === 'elsewhere' && s.dirty === 'true' && s.pending === ${JSON.stringify(zh['privacy.unsavedElsewhere'] + ' · ' + levelLabel)}`);
    ok(awayAt > 0 && !state.missed, 'F5 an unsaved privacy draft keeps its save bar elsewhere and says the changes are above ' + JSON.stringify(state));
    await scrollTop();
    state = await footer(`s.inView && s.privacy && s.context === 'section' && s.pending === ${JSON.stringify(zh['privacy.unsaved'] + ' · ' + levelLabel)}`);
    ok(!state.missed, 'F6 back at the privacy section the pending line is the ordinary unsaved line ' + JSON.stringify(state));
    await fx.evaluate(`(() => { document.getElementById('privacyAdvanced').open = true; const value = document.getElementById('privacyRuleValue'); value.value = 'SYNTHETIC-UNADDED-RULE'; value.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
    await scrollToSection('cfgStewardGroupPermission');
    state = await footer(`!s.inView && s.privacy && s.context === 'elsewhere' && s.pending === ${JSON.stringify(zh['privacy.ruleEntryPendingElsewhere'])}`);
    ok(!state.missed, 'F7 a rule typed but not added is named as pending above while elsewhere ' + JSON.stringify(state));
    await scrollTop();
    await footer(`s.inView`);
    await click('privacyCancelRuleEdit'); await trialIdle();
    await fx.evaluate(`document.getElementById('privacyAdvanced').open = false; document.getElementById('privacyLevel-off').click(); true`);
    state = await footer(`s.inView && s.dirty === 'false' && s.pending === ${JSON.stringify(zh['privacy.noPending'])}`);
    ok(!state.missed, 'F8 reverting the draft at the privacy section leaves nothing pending ' + JSON.stringify(state));
    await scrollToSection('cfgStewardGroupPermission');
    state = await footer(`!s.inView && !s.privacy && !s.active && s.close && s.status`);
    ok(!state.missed, 'F9 with nothing pending, scrolling away returns the normal footer again ' + JSON.stringify(state));
    await scrollTop(); await footer(`s.inView`);
    await click('privacyTechnical');
    await scrollToSection('cfgStewardGroupPermission');
    await footer(`!s.inView && s.privacy && s.dirty === 'true'`);
    await click('privacyReload');
    state = await footer(`!s.inView && !s.privacy && !s.active && s.close && s.status && s.operation === '' && s.dirty === 'false'`);
    ok(!state.missed, 'F9b discarding from another section restores Close without an extra scroll ' + JSON.stringify(state));

    /* ── ① 在别处保存：回执留到用户滚走为止 ── */
    await scrollTop(); await footer(`s.inView`);
    await click('privacyTechnical');
    const saveAt = await scrollToSection('cfgStewardGroupPermission');
    state = await footer(`!s.inView && s.privacy && s.save && s.context === 'elsewhere' && s.dirty === 'true'`);
    ok(!state.missed, 'R0 a pending technical-information change keeps the save bar on the permission sections ' + JSON.stringify(state));
    await click('privacySave');
    state = await footer(`!s.inView && s.privacy && s.dirty === 'false' && s.operation === ${JSON.stringify(zh['privacy.saved'])} && s.pending === ${JSON.stringify(zh['privacy.noPending'])}`);
    ok(!state.missed, 'R1 saving from elsewhere keeps the receipt visible in the save bar ' + JSON.stringify(state));
    const saved = JSON.parse(fs.readFileSync(path.join(fx.home, 'config.json'), 'utf8'));
    ok(saved.privacyTechnicalV1 === true && (saved.privacyModeV1 || 'off') === 'off', 'R2 the save went through the privacy route and changed only technical information');
    const leaveAt = await scrollToSection('dataBackupSettings');
    state = await footer(`!s.inView && !s.privacy && !s.active && s.close && s.status`);
    ok(Math.abs(leaveAt - saveAt) > 64 && !state.missed, `R3 scrolling away from the receipt (${saveAt} → ${leaveAt}) returns the normal footer ` + JSON.stringify(state));

    /* ── ② 已保存的保护档位命中：说用的是已保存的设置 ── */
    await scrollTop(); await footer(`s.inView`);
    const encryptionAvailable = await fx.evaluate(`document.getElementById('privacyPlatformNotice').hidden`);
    if (!encryptionAvailable) console.log('SKIP S1-S2 saving a protection level needs local credential encryption, which this platform does not offer');
    else {
      await click('privacyLevel-enhanced'); await click('privacySave');
      ok(!!await fx.waitForEval(`document.getElementById('privacyStatus').textContent === ${JSON.stringify(zh['privacy.saved'])} && document.getElementById('privacyPending').dataset.dirty === 'false' && !document.getElementById('privacyTestRules').disabled ? 1 : null`, 1500),
        'S1 the personal-data level is saved with local encryption');
      await click('privacyTestRules');
      const savedOn = await fx.waitForEval(`(() => { if (document.getElementById('privacyTestRules').disabled) return null; const status = document.getElementById('privacyStatus').textContent;
        return status === ${JSON.stringify(zh['privacy.testedSaved'])} ? { status, masks: [...document.querySelectorAll('#privacyRuleOutput .privacy-mask')].map(node => node.textContent) } : null; })()`);
      ok(!!savedOn && !savedOn.status.includes('尚未保存') && savedOn.masks.includes(emailMask), 'S2 testing the saved protection level says it used the saved settings ' + JSON.stringify(savedOn));
    }
    ok(fx.exceptions.length === 0, 'Z no uncaught browser exception ' + JSON.stringify(fx.exceptions.slice(0, 3)));
  } catch (error) { runner.fail('fatal: ' + String(error && (error.stack || error.message) || error).slice(0, 400)); }
  finally { if (fx) await fx.close({ keepRoot: runner.failures > 0 }); }
  runner.done({ exit: true });
})();
