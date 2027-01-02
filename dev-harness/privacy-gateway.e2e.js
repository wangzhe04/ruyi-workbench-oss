'use strict';
require('./lib/self-isolate-home');
const fs = require('node:fs'), path = require('node:path');
const os = require('node:os');
const { createRunner } = require('./lib/harness');
const { startBrowserFixture } = require('./lib/browser-fixture');
const t = createRunner('PRIVACY GATEWAY');
const email = 'fixture-contact@example.test', phone = '13800138000', secret = 'sk-fixture-only-123456789012345678901234567890';
const identityPrefix = '11010120000101001', identityWeights = [7, 9, 10, 5, 8, 4, 2, 1, 6, 3, 7, 9, 10, 5, 8, 4, 2];
const syntheticIdentity = identityPrefix + '10X98765432'[identityWeights.reduce((sum, n, i) => sum + n * Number(identityPrefix[i]), 0) % 11];
async function main() {
  let fx, step = 0; const requests = [], echoProof = { email: '', phone: '' };
  try {
    // Actual engine regression uses an isolated home and a synthetic transport, independently
    // of the browser fixture below. A negative reference must not poison the next request.
    for (const protocol of ['chat', 'responses', 'anthropic']) {
      const regression = require('node:child_process').spawnSync(process.execPath, [path.join(__dirname, 'privacy-31/reference-history-quarantine-repro.js'), '--protocol=' + protocol], { encoding: 'utf8', windowsHide: true, timeout: 120000 });
      t.ok(regression.status === 0 && regression.stdout.includes('"desiredContract": true'), 'H0 ' + protocol + ': refused references recover in the actual main/child engines while execution stays strict and canonical audit survives');
      if (regression.status !== 0) throw Error('history_quarantine_regression_failed_' + protocol);
      const typed = require('node:child_process').spawnSync(process.execPath, [path.join(__dirname, 'privacy-31/typed-turn-recovery-repro.js'), '--protocol=' + protocol], { encoding: 'utf8', windowsHide: true, timeout: 45000 });
      t.ok(typed.status === 0 && typed.stdout.includes('"desiredContract": true'), 'H1 ' + protocol + ': typed content recovery preserves completed writes, command count, canonical audit and the next actual turn without sending originals');
      if (typed.status !== 0) throw Error('typed_recovery_regression_failed_' + protocol);
    }
    if (process.platform !== 'win32') { console.log('SKIP production privacy fixture requires Windows DPAPI; portable gateway behavior is covered by unit tests'); return; }
    const stewardRegression = require('node:child_process').spawnSync(process.execPath, [path.join(__dirname, 'privacy-31/steward-privacy-repro.js')], { encoding: 'utf8', windowsHide: true, timeout: 45000 });
    t.ok(stewardRegression.status === 0 && stewardRegression.stdout.includes('"desiredContract": true'), 'S0 steward natural-rule operations persist only at successful settlement, cover input/tool roundtrips and preserve provenance/config guards');
    if (stewardRegression.status !== 0) throw Error('steward_privacy_regression_failed');
    fx = await startBrowserFixture({ prefix: 'ruyi-privacy-ui-', ok: t.ok,
      config: { newLook: false, stewardEnabledV1: false, schedulerEnabledV1: false, importAgentInstructions: false, permissionMode: 'acceptEdits', toolLoadingMode: 'full', bridgeExternalToolsToProvider: false, runtimeOptimizationShadowV1: false, contextAutoCompactEnabled: false },
      prepare: async ({ work }) => { fs.writeFileSync(path.join(work, 'contact.txt'), JSON.stringify({ email, phone, apiKey: secret, employee: 'EMP-1234' })); },
      provider: ctx => {
        requests.push(ctx.body);
        if (!ctx.body.stream) { ctx.text('fixture'); ctx.stop(); return; }
        if (ctx.body.model === 'fake-second-model') {
          if (!ctx.messages.some(message => message.role === 'tool')) ctx.toolCall('file_read', { path: 'contact.txt' });
          else { ctx.text('PROVIDER_B_PROTECTED_OK'); ctx.stop(); }
          return;
        }
        step++;
        if (step === 1) ctx.toolCall('file_read', { path: 'contact.txt' });
        else if (step === 2) {
          const output = ctx.messages.filter(m => m.role === 'tool').at(-1)?.content || '';
          const token = output.match(/\[\[RUYI_PVT:EMAIL:[a-f0-9]{32}\]\]/)?.[0];
          ctx.toolCall('file_write', { path: 'restored.txt', content: 'Contact: ' + (token || 'MISSING_REFERENCE') });
        } else if (step === 3) {
          const outputs = ctx.messages.filter(message => message.role === 'tool').map(message => String(message.content || '')).join('\n');
          echoProof.email = outputs.match(/\[\[RUYI_PVT:EMAIL:[a-f0-9]{32}\]\]/)?.[0] || '';
          echoProof.phone = outputs.match(/\[\[RUYI_PVT:PHONE:[a-f0-9]{32}\]\]/)?.[0] || '';
          ctx.text('MODEL_ECHO_BEGIN email '); ctx.text(echoProof.email.slice(0, 21)); ctx.text(echoProof.email.slice(21));
          ctx.text('; phone '); ctx.text(echoProof.phone.slice(0, 19)); ctx.text(echoProof.phone.slice(19)); ctx.text(' MODEL_ECHO_END'); ctx.stop();
        } else { ctx.text('FOLLOWUP_VISIBLE_OK'); ctx.stop(); }
      } });
    const shots = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-privacy-ux-shots-'));
    async function openChatPrivacy() {
      await fx.resize(390, 844); await fx.setLens('classic');
      await fx.evaluate(`document.querySelector('#composerMoreBtn').click();true`);
      if (!await fx.waitForEval(`document.querySelector('.popover #chatPrivacyIndicator') ? 1 : null`)) throw Error('privacy_more_item_missing');
      await fx.evaluate(`document.querySelector('#chatPrivacyIndicator').click();true`); await fx.resize(1440, 1000);
    }
    await fx.request('POST','/api/config',{stewardEnabledV1:true,stewardPollMs:120000}); await fx.cdp.send('Page.reload');
    if (!await fx.waitForEval(`window.state?.config?.stewardEnabledV1 && document.querySelector('#stewardComposerPlus') ? 1 : null`)) throw Error('steward_menu_fixture_ready');
    for (const theme of ['light','dark']) for (const width of [1280,768,390]) for (const lens of ['classic','steward']) {
      await fx.resize(width, width === 390 ? 844 : 900); await fx.setLens(lens);
      await fx.evaluate(`document.documentElement.setAttribute('data-theme',${JSON.stringify(theme)});true`);
      t.ok(await fx.evaluate(`!document.querySelector('#chatPrivacyIndicator') && !document.querySelector('#stewardPrivacyIndicator') && !document.querySelector('.privacy-composer-indicator')`), `MENU ${theme}/${width}/${lens}: default composer has no persistent privacy control`);
      fs.writeFileSync(path.join(shots, `composer-${lens}-${theme}-${width}.png`), await fx.screenshot());
      if (lens === 'classic' && width > 560) {
        t.ok(await fx.evaluate(`getComputedStyle(document.querySelector('#composerMoreBtn')).display==='none'`), `MENU ${theme}/${width}: wide chat keeps its existing toolbar visibility`); continue;
      }
      const more = lens === 'classic' ? '#composerMoreBtn' : '#stewardComposerPlus', item = lens === 'classic' ? '#chatPrivacyIndicator' : '#stewardPrivacyIndicator';
      await fx.evaluate(`document.querySelector(${JSON.stringify(more)}).click();true`);
      t.ok(await fx.waitForEval(`(() => {const item=document.querySelector(${JSON.stringify(item)});if(!item)return false;const css=getComputedStyle(item);return !!item.closest('.popover .composer-more-pop') && !!item.querySelector('svg') && item.dataset.privacy==='off' && css.display==='grid' && css.textDecorationLine==='none' && item.querySelector('.privacy-menu-copy').textContent.includes('隐私保护') && item.querySelector('.privacy-menu-state').textContent==='未脱敏';})()`), `MENU ${theme}/${width}/${lens}: existing More menu shows a styled shield, explanation and actual saved state`);
      if (!await fx.waitForEval(`document.querySelector('.popover')?.getAnimations({subtree:true}).every(animation=>animation.playState!=='running')`)) throw Error('menu_animation_settle');
      fs.writeFileSync(path.join(shots, `menu-${lens}-${theme}-${width}.png`), await fx.screenshot());
      await fx.escape();
      t.ok(await fx.evaluate(`!document.querySelector('.popover') && !document.querySelector(${JSON.stringify(item)}) && document.activeElement===document.querySelector(${JSON.stringify(more)})`), `MENU ${theme}/${width}/${lens}: Escape uses the existing close and focus-return behavior`);
    }
    await fx.resize(1440,1000); await fx.setLens('classic');
    await fx.request('POST','/api/config',{stewardEnabledV1:false}); await fx.cdp.send('Page.reload');
    if (!await fx.waitForEval(`window.state?.config?.stewardEnabledV1===false && document.querySelector('#openSettingsBtn') ? 1 : null`)) throw Error('classic_fixture_ready');
    const selectionBefore = JSON.parse(fs.readFileSync(path.join(fx.home, 'config.json'), 'utf8'));
    const modelSelection = config => JSON.stringify({ activeProvider: config.activeProvider, lastUsedEngineRoute: config.lastUsedEngineRoute });
    const unauth = await fetch('http://127.0.0.1:' + fx.appPort + '/api/privacy/settings');
    t.ok(unauth.status === 403, 'A1 privacy administration requires a token even on loopback');
    // Something is not saved: closing asks once, and "go back" leaves the window open with every word in it.
    const closeAndGoBack = async () => {
      await fx.evaluate(`document.querySelector('#settingsModal [data-close-modal]').click();true`);
      t.ok(await fx.waitForEval(`[...document.querySelectorAll('.modal-backdrop.dynamic .row-actions button')].map(n=>n.textContent).join('|')==='不保存，直接关闭|回去看看' && !document.querySelector('#settingsModal').classList.contains('hidden')`), 'UX8b closing the settings over an unsaved privacy draft asks first');
      await fx.evaluate(`document.querySelector('.modal-backdrop.dynamic .row-actions .primary').click();true`);
      if (!await fx.waitForEval(`!document.querySelector('.modal-backdrop.dynamic') && !document.querySelector('#settingsModal').classList.contains('hidden')`)) throw Error('unsaved_question_stays');
    };
    await fx.evaluate(`(() => { const original=window.fetch;window.holdPrivacyLoad=true;window.fetch=function(input,init){if(window.holdPrivacyLoad && String(input).endsWith('/api/privacy/settings') && (!init?.method || init.method==='GET'))return new Promise((resolve,reject)=>{window.releasePrivacyLoad=()=>{window.holdPrivacyLoad=false;original.call(window,input,init).then(resolve,reject)};});return original.apply(this,arguments)};return true;})()`);
    await fx.evaluate(`document.querySelector('#openSettingsBtn').click(); document.querySelector('[data-stab="security"]').click(); true`);
    t.ok(await fx.waitForEval(`typeof window.releasePrivacyLoad==='function' && [...document.querySelectorAll('#privacyLevels input,#privacyEncryption,#privacySave,#privacyTestRules')].every(el=>el.disabled)`), 'UX0 pending initial load disables editing instead of silently discarding a selection');
    await fx.evaluate(`window.releasePrivacyLoad();true`);
    const ready = await fx.waitForEval(`!document.querySelector('#settingsModal').classList.contains('hidden') && document.querySelector('#privacyMode') && !document.querySelector('#privacyMode').disabled && document.querySelector('#privacyRules').value === '[]'`);
    t.ok(ready, 'A2 security settings contain a loaded privacy panel in the real browser');
    t.ok(await fx.evaluate(`document.querySelector('#privacySavedSummary').dataset.mode==='off' && document.querySelector('#privacySavedSummary').textContent.includes('脱敏未开启') && !document.querySelector('#chatPrivacyIndicator') && !document.querySelector('#privacySaveEncryption') && document.querySelectorAll('#privacyLevels input[type=radio]').length===4 && !document.querySelector('#privacyAdvanced').open && !document.querySelector('#privacyBackup').open`), 'UX1 saved off state and four localized cards are distinct from collapsed advanced controls');
    await fx.evaluate(`document.querySelector('#settingsModal [data-close-modal]').click();true`); await openChatPrivacy();
    t.ok(await fx.waitForEval(`!document.querySelector('#settingsModal').classList.contains('hidden') && document.querySelector('#stab-security').classList.contains('active') && !document.querySelector('#privacyTestRules').disabled`), 'UX1b the actual composer privacy entry opens the loaded security panel');
    await fx.evaluate(`document.querySelector('#privacyLevel-enhanced').click();document.querySelector('#privacyLevel-off').click();true`);
    t.ok(await fx.evaluate(`!document.querySelector('#privacyEncryption').checked && document.querySelector('#privacyPending').dataset.dirty==='false' && document.querySelector('#privacySave').disabled`), 'UX1c returning to off before saving removes only automatically required encryption');
    await fx.evaluate(`document.querySelector('#privacyEncryption').click();document.querySelector('#privacyLevel-enhanced').click();document.querySelector('#privacyLevel-off').click();true`);
    t.ok(await fx.evaluate(`document.querySelector('#privacyEncryption').checked && document.querySelector('#privacyPending').dataset.dirty==='true'`), 'UX1d switching levels retains a separately chosen encryption draft');
    await fx.evaluate(`document.querySelector('#privacyEncryption').click();true`);
    await fx.evaluate(`window.privacyWrites=[];window.privacyModelWrites=[];const privacyFetch=window.fetch;window.fetch=function(input,init){const url=String(input);if(init?.method==='POST'){const body=JSON.parse(init.body||'{}');if(/api\\/privacy\\/(settings|encryption)$/.test(url))window.privacyWrites.push({url,body});if(url.endsWith('/api/privacy/use-native') || url.endsWith('/api/config') && ['activeProvider','lastUsedEngineRoute'].some(key=>Object.prototype.hasOwnProperty.call(body,key)))window.privacyModelWrites.push({url});}return privacyFetch.apply(this,arguments)}; document.querySelector('#privacyLevel-enhanced').click(); true`);
    t.ok(await fx.evaluate(`document.querySelector('#privacyEncryption').checked && document.querySelector('#privacyPending').dataset.dirty==='true' && document.querySelector('#privacySavedSummary').dataset.mode==='off' && document.querySelector('#privacySave').textContent.includes('加密') && privacyWrites.length===0`), 'UX2 selecting personal data only stages explicit encryption; saved state and zero writes remain honest');
    await fx.evaluate(`document.querySelector('#privacyAdvanced').open=true;document.querySelector('#privacyRuleValue').value='SYNTHETIC-UNADDED-RULE';document.querySelector('#privacyRuleValue').dispatchEvent(new Event('input',{bubbles:true}));true`);
    t.ok(await fx.evaluate(`document.querySelector('#privacySave').disabled && document.querySelector('#privacyReload').disabled && document.querySelector('#privacyTestRules').disabled && document.querySelector('#privacyRules').disabled && document.querySelector('#privacyAddExample-field').disabled && !document.querySelector('#privacyCancelRuleEdit').hidden && document.querySelector('#privacyPending').textContent.includes('尚未加入草稿') && JSON.parse(document.querySelector('#privacyRules').value).length===0 && privacyWrites.length===0`), 'RULE0 an unsubmitted rule visibly blocks save, reload, preview and conflicting editors instead of silently ignoring its text');
    await closeAndGoBack(); await openChatPrivacy();
    t.ok(await fx.waitForEval(`!document.querySelector('#privacyAddRule').disabled && document.querySelector('#privacyRuleValue').value==='SYNTHETIC-UNADDED-RULE' && document.querySelector('#privacySave').disabled && document.querySelector('#privacyReload').disabled && JSON.parse(document.querySelector('#privacyRules').value).length===0`), 'RULE0b reopening settings preserves a rule entry that has not been added to the draft');
    await fx.evaluate(`document.querySelector('#privacyCancelRuleEdit').click();true`);
    t.ok(await fx.waitForEval(`!document.querySelector('#privacySave').disabled && !document.querySelector('#privacyReload').disabled && document.querySelector('#privacyRuleValue').value==='' && JSON.parse(document.querySelector('#privacyRules').value).length===0`), 'RULE0c explicit cancel clears only the unsubmitted row and restores normal draft actions');
    await fx.evaluate(`document.querySelector('#privacyAdvanced').open=true;document.querySelector('#privacyRuleKind').value='literal';document.querySelector('#privacyRuleKind').dispatchEvent(new Event('change'));document.querySelector('#privacyRuleValue').value='SYNTHETIC-EXISTING-PROJECT';document.querySelector('#privacyAddRule').click();true`);
    t.ok(await fx.waitForEval(`!document.querySelector('#privacyAddRule').disabled && JSON.parse(document.querySelector('#privacyRules').value).length===1 && document.querySelector('#privacyRuleList').textContent.includes('SYNTHETIC-EXISTING-PROJECT') && !document.querySelector('#privacyRawRules').open && privacyWrites.length===0`), 'RULE1 a simple exact-text form adds a draft rule without JSON editing or a write');
    await fx.evaluate(`document.querySelector('#privacyRuleExamples').open=true;document.querySelector('#privacyAddExample-literal').click();true`);
    if (!await fx.waitForEval(`!document.querySelector('#privacyAddExample-field').disabled`)) throw Error('example_literal_settle');
    await fx.evaluate(`document.querySelector('#privacyAddExample-field').click();true`);
    if (!await fx.waitForEval(`!document.querySelector('#privacyAddExample-regex').disabled`)) throw Error('example_field_settle');
    await fx.evaluate(`document.querySelector('#privacyAddExample-regex').click();true`);
    t.ok(await fx.waitForEval(`!document.querySelector('#privacyAddExample-regex').disabled && (()=>{const rows=JSON.parse(document.querySelector('#privacyRules').value);return rows.length===4 && rows[0].value==='SYNTHETIC-EXISTING-PROJECT' && ['literal','field','regex'].every(kind=>rows.some(row=>row.kind===kind)) && privacyWrites.length===0})()`), 'RULE2 all three synthetic examples append to existing draft rules without replacing or saving them');
    await fx.evaluate(`document.querySelector('#privacyAdvanced').scrollIntoView({block:'start'});true`);
    fs.writeFileSync(path.join(shots,'privacy-rules-editor.png'),await fx.screenshot());
    await fx.evaluate(`document.querySelector('#privacyRuleExamples').scrollIntoView({block:'start'});true`);
    fs.writeFileSync(path.join(shots,'privacy-rules-examples.png'),await fx.screenshot());
    await fx.evaluate(`document.querySelector('#privacyAddExample-regex').click();true`);
    t.ok(await fx.waitForEval(`!document.querySelector('#privacyAddExample-regex').disabled && JSON.parse(document.querySelector('#privacyRules').value).length===4 && privacyWrites.length===0`), 'RULE3 adding the same example twice does not duplicate or save it');
    await fx.evaluate(`document.querySelector('[data-rule-edit="0"]').click();true`);
    if (!await fx.waitForEval(`!document.querySelector('#privacyAddRule').disabled`)) throw Error('edit_rule_settle');
    t.ok(await fx.evaluate(`document.querySelector('[data-rule-edit="1"]').disabled && document.querySelector('[data-rule-remove="1"]').disabled && document.querySelector('#privacyAddExample-literal').disabled && document.querySelector('#privacyRules').disabled && !document.querySelector('#privacyCancelRuleEdit').hidden && document.querySelector('#privacySave').disabled`), 'RULE3b selecting a rule for editing cannot be overwritten by another row, examples, raw JSON or global save');
    await fx.evaluate(`document.querySelector('#privacyRuleValue').value='SYNTHETIC-EDITED-PROJECT';document.querySelector('#privacyAddRule').click();true`);
    t.ok(await fx.waitForEval(`!document.querySelector('#privacyAddRule').disabled && JSON.parse(document.querySelector('#privacyRules').value)[0].id==='custom-rule' && JSON.parse(document.querySelector('#privacyRules').value)[0].value==='SYNTHETIC-EDITED-PROJECT' && JSON.parse(document.querySelector('#privacyRules').value).length===4 && privacyWrites.length===0`), 'RULE4 edit updates one draft rule in place and preserves the remaining rules');
    await fx.evaluate(`document.querySelector('#privacyTrial').open=true;document.querySelector('#privacyTrialExample').value='customer';document.querySelector('#privacyFillExample').click();true`);
    if (!await fx.waitForEval(`!document.querySelector('#privacyTestRules').disabled`)) throw Error('fill_example_settle');
    t.ok(await fx.evaluate(`document.querySelector('#privacyRuleSample').value.includes('CUSTOMER-DEMO-4821') && JSON.parse(document.querySelector('#privacyRules').value).length===4 && privacyWrites.length===0`), 'RULE5 sample filling only populates the existing playground textarea');
    await fx.evaluate(`document.querySelector('#privacyTestRules').click();true`);
    // 3.1 发布前：试验结果不再印内部代号，改印「«已保护：内部信息»」（类别标签见 privacy.masked）；代号、区间与规则编号只进折叠的技术细节。
    t.ok(await fx.waitForEval(`!document.querySelector('#privacyTestRules').disabled && [...document.querySelectorAll('#privacyRuleOutput .privacy-mask')].some(n=>n.textContent==='«已保护：内部信息»') && !document.querySelector('#privacyRuleOutput').textContent.includes('[[RUYI_PVT') && !document.querySelector('#privacyRuleOutput').textContent.includes('CUSTOMER-DEMO-4821') && document.querySelector('#privacyRuleOutput').textContent.includes('public note') && privacyWrites.length===0 && document.querySelector('#privacySavedSummary').dataset.mode==='off'`), 'RULE6 the field example uses the existing preview API, hides only the selected value and never activates the draft');
    const custom = [{ id: 'employee', kind: 'regex', value: 'EMP-[0-9]{4}', flags: 'i', category: 'INTERNAL' }];
    const unchanged = fs.readFileSync(path.join(fx.home, 'config.json'), 'utf8');
    await fx.evaluate(`document.querySelector('#privacyAdvanced').open=true;document.querySelector('#privacyRawRules').open=true;document.querySelector('#privacyTrial').open=true;document.querySelector('#privacyRules').value='{broken';document.querySelector('#privacyRules').dispatchEvent(new Event('input',{bubbles:true}));document.querySelector('#privacySave').click();true`);
    t.ok(await fx.waitForEval(`document.querySelector('#privacyStatus').textContent.includes('不是有效 JSON') && !document.querySelector('#privacySave').disabled`), 'UX3 malformed draft remains editable and cannot masquerade as saved');
    t.ok(fs.readFileSync(path.join(fx.home, 'config.json'), 'utf8') === unchanged, 'UX3b rejected local draft does not write configuration');
    await fx.evaluate(`document.querySelector('#privacyRuleValue').value='SYNTHETIC-CANNOT-OVERWRITE-JSON';document.querySelector('#privacyRuleValue').dispatchEvent(new Event('input',{bubbles:true}));document.querySelector('#privacyAddRule').click();true`);
    t.ok(await fx.waitForEval(`!document.querySelector('#privacyAddRule').disabled && document.querySelector('#privacyRules').value==='{broken' && document.querySelector('#privacyStatus').textContent.includes('不是有效 JSON') && document.querySelector('#privacySave').disabled`), 'RULE7 an invalid advanced JSON draft cannot be replaced by adding a form row');
    await fx.evaluate(`document.querySelector('#privacyCancelRuleEdit').click();true`);
    if(!await fx.waitForEval(`!document.querySelector('#privacyAddRule').disabled`))throw Error('cancel_invalid_json_row');
    await fx.evaluate(`document.querySelector('#privacyRules').value=${JSON.stringify(JSON.stringify(custom))}; document.querySelector('#privacyRules').dispatchEvent(new Event('input',{bubbles:true}));document.querySelector('#privacyRuleSample').value='employee EMP-1234 <img src=x onerror=window.privacyXss=1>'; document.querySelector('#privacyTestRules').click(); true`);
    t.ok(await fx.waitForEval(`[...document.querySelectorAll('#privacyRuleOutput .privacy-mask')].some(n=>n.textContent==='«已保护：内部信息»') && !document.querySelector('#privacyRuleOutput').textContent.includes('[[RUYI_PVT') && document.querySelector('#privacyRuleHits').textContent.includes('内部信息：') && !document.querySelector('#privacyRuleHits').textContent.includes('employee') && document.querySelector('#privacyRuleTechnical').textContent.includes('employee') && !document.querySelector('#privacyTrialTechnical').open && document.querySelector('#privacyRuleVersion').textContent.length > 10 && !document.querySelector('#privacyTestRules').disabled`), 'P3-1 browser tests draft regex through the worker and displays readable matches, rule ids only in collapsed technical details, and version');
    t.ok(await fx.evaluate(`!window.privacyXss && !document.querySelector('#privacyRuleOutput img') && document.querySelector('#privacyRuleOutput').textContent.includes('<img')`), 'P3-2 untrusted sample renders as text, never HTML');
    t.ok(fs.readFileSync(path.join(fx.home, 'config.json'), 'utf8') === unchanged && !fs.existsSync(path.join(fx.home, 'privacy-scopes')), 'P3-3 playground leaves configuration and mapping storage untouched');
    await fx.evaluate(`document.querySelector('#privacyLevel-basic').click();document.querySelector('#privacyRuleSample').value=${JSON.stringify('身份证号码：' + syntheticIdentity)};document.querySelector('#privacyTestRules').click();true`);
    t.ok(await fx.waitForEval(`!document.querySelector('#privacyTestRules').disabled && document.querySelector('#privacyRuleOutput').textContent.includes(${JSON.stringify(syntheticIdentity)})`), 'UX7 credentials-only draft does not falsely promise identity protection');
    await fx.evaluate(`document.querySelector('#privacyLevel-enhanced').click();document.querySelector('#privacyTestRules').click();true`);
    t.ok(await fx.waitForEval(`!document.querySelector('#privacyTestRules').disabled && [...document.querySelectorAll('#privacyRuleOutput .privacy-mask')].some(n=>n.textContent==='«已保护：身份信息»') && !document.querySelector('#privacyRuleOutput').textContent.includes('[[RUYI_PVT') && !document.querySelector('#privacyRuleOutput').textContent.includes(${JSON.stringify(syntheticIdentity)}) && document.querySelector('#privacySavedSummary').dataset.mode==='off'`), 'UX7b personal-data draft conceals a checksum-valid synthetic identity without enabling the saved policy');
    const invalid = await fx.request('POST', '/api/privacy/settings', { mode: 'enhanced', technical: false, rules: [{ ...custom[0], value: '(' }] });
    const generic = await fx.request('POST', '/api/config', { privacyRulesV1: custom });
    t.ok(invalid.status === 409 && generic.status === 409 && fs.readFileSync(path.join(fx.home, 'config.json'), 'utf8') === unchanged, 'P3-4 syntax errors and generic-config bypass cannot save rules');
    const timeout = await fetch('http://127.0.0.1:' + fx.appPort + '/api/privacy/rules/test', { method: 'POST', headers: { 'x-wcw-token': fx.token, 'content-type': 'application/json' }, body: JSON.stringify({ mode: 'enhanced', technical: false, rules: [{ ...custom[0], value: '(a+)+$' }], sample: 'a'.repeat(40000) + '!' }) });
    const timeoutBody = await timeout.json();
    t.ok(timeout.status === 409 && timeoutBody.error.code === 'privacy.regex_timeout' && timeout.headers.get('cache-control') === 'no-store', 'P3-5 catastrophic regex terminates with a sanitized non-cacheable response');
    t.ok(await fx.evaluate(`document.querySelector('#privacySavedSummary').dataset.mode==='off' && privacyWrites.length===0 && document.querySelector('#privacyPending').dataset.dirty==='true'`), 'A2b testing a selected draft does not enable protection or encrypt storage');
    await fx.evaluate(`document.querySelector('#privacyTrial').open=false;document.querySelector('#privacyAdvanced').open=false;document.querySelector('#settingsBody').scrollTop=0;true`);
    fs.writeFileSync(path.join(shots, 'privacy-dark.png'), await fx.screenshot());
    t.ok(await fx.evaluate(`(() => {const body=document.querySelector('#settingsBody'),bar=document.querySelector('.privacy-savebar'),save=document.querySelector('#privacySave'),footer=bar.closest('.modal-foot');const bounds=body.getBoundingClientRect(),action=save.getBoundingClientRect();return !!footer && !document.querySelector('#privacySettings').contains(bar) && getComputedStyle(bar).position==='static' && bounds.bottom<=footer.getBoundingClientRect().top+1 && action.top>=footer.getBoundingClientRect().top && action.bottom<=innerHeight && document.querySelectorAll('#privacySave').length===1;})()`), 'UX10 the only save action occupies the real modal footer outside the scrolling body, never a sticky overlay');
    await fx.evaluate(`document.querySelector('#privacyTrial').open=true;document.querySelector('#privacyRuleSample').scrollIntoView({block:'center'});true`);
    t.ok(await fx.evaluate(`(() => {const sample=document.querySelector('#privacyRuleSample'),box=sample.getBoundingClientRect(),hit=document.elementFromPoint(box.left+box.width/2,box.top+box.height/2);return hit===sample && box.bottom<=document.querySelector('#settingsModal .modal-foot').getBoundingClientRect().top;})()`), 'UX10b scrolling to the trial textarea leaves its actual input surface visible and clickable above the footer');
    fs.writeFileSync(path.join(shots,'privacy-trial-unobstructed.png'),await fx.screenshot());
    await fx.evaluate(`document.querySelector('#privacyTrial').open=false;document.querySelector('#settingsBody').scrollTop=0;true`);
    await closeAndGoBack(); await openChatPrivacy();
    t.ok(await fx.waitForEval(`!document.querySelector('#privacyTestRules').disabled && document.querySelector('#privacyPending').dataset.dirty==='true' && document.querySelector('#privacyMode').value==='enhanced' && document.querySelector('#privacyRules').value.includes('employee') && document.querySelector('#privacySavedSummary').dataset.mode==='off'`), 'UX8 reopening settings preserves the draft while refreshing the saved off summary');
    t.ok(await fx.evaluate(`document.querySelector('#privacySavedSummary').getBoundingClientRect().top>=document.querySelector('#settingsBody').getBoundingClientRect().top && document.querySelector('#privacyLevels').getBoundingClientRect().top<document.querySelector('#settingsModal .modal-foot').getBoundingClientRect().top`), 'UX8a the privacy menu opens the effective summary and level editor rather than jumping to an unrelated permission field');
    await fx.request('POST', '/api/config', { theme: 'light' });
    await fx.evaluate(`document.documentElement.setAttribute('data-theme','light');true`);
    if(!await fx.waitForEval(`getComputedStyle(document.querySelector('#privacyReload')).backgroundColor===getComputedStyle(document.querySelector('#settingsModal .modal-foot')).backgroundColor`))throw Error('light_footer_transition_settle');
    fs.writeFileSync(path.join(shots, 'privacy-light.png'), await fx.screenshot());
    await fx.evaluate(`import('/js/i18n.js').then(m=>m.setLocale('en-US'))`);
    t.ok(await fx.evaluate(`document.querySelector('#privacySavedSummary').textContent.includes('Redaction is off') && document.querySelector('#privacyPending').textContent.includes('Unsaved') && document.querySelector('#privacyMode').value==='enhanced' && document.querySelector('#privacyRules').value.includes('employee') && !document.querySelector('#chatPrivacyIndicator')`), 'UX8b live localization updates saved and draft labels without resetting inputs or adding a composer control');
    fs.writeFileSync(path.join(shots, 'privacy-english.png'), await fx.screenshot());
    await fx.resize(390, 844);
    fs.writeFileSync(path.join(shots, 'privacy-narrow.png'), await fx.screenshot());
    t.ok(await fx.evaluate(`document.querySelector('#privacySettings').scrollWidth<=document.querySelector('#privacySettings').clientWidth+1 && [...document.querySelectorAll('#privacyLevels label')].every(el=>el.scrollWidth<=el.clientWidth+1) && document.querySelector('#privacySave').getBoundingClientRect().bottom<=innerHeight && document.querySelector('#settingsBody').getBoundingClientRect().bottom<=document.querySelector('#settingsModal .modal-foot').getBoundingClientRect().top+1`), 'UX4 narrow cards and the footer stay in bounds without covering the scrolling panel');
    await fx.resize(1440, 1000); await fx.evaluate(`import('/js/i18n.js').then(m=>m.setLocale('zh-CN'))`); console.log('PRIVACY UX SCREENSHOTS '+shots);
    await fx.evaluate(`document.querySelector('#privacySave').click(); true`);
    const saved = await fx.waitForEval(`document.querySelector('#privacyStatus').textContent.includes('已保存')`);
    t.ok(saved, 'A3 privacy switch saves through the dedicated production API');
    const cfg = JSON.parse(fs.readFileSync(path.join(fx.home, 'config.json')));
    t.ok(cfg.privacyModeV1 === 'enhanced' && cfg.credentialEncryptionV1, 'A4 selected mode and encrypted storage are persisted');
    t.ok(await fx.evaluate(`privacyWrites.length===1 && privacyWrites[0].url.endsWith('/settings') && privacyWrites[0].body.expectedEncryption===false && typeof privacyWrites[0].body.expectedRuleVersion==='string' && document.querySelector('#privacySavedSummary').dataset.mode==='enhanced' && document.querySelector('#privacyPending').dataset.dirty==='false'`), 'UX5 one explicit CAS save applies encryption and personal protection and refreshes the authoritative summary');
    await fx.evaluate(`document.querySelector('#settingsModal [data-close-modal]').click();true`); await fx.resize(390,844);
    await fx.evaluate(`document.querySelector('#composerMoreBtn').click();true`);
    t.ok(await fx.waitForEval(`document.querySelector('.popover #chatPrivacyIndicator')?.dataset.privacy==='enhanced' && document.querySelector('#chatPrivacyIndicator .privacy-menu-state').textContent==='个人信息'`), 'MENU saved mode is read from the real cache when the existing More menu is opened later');
    await fx.evaluate(`document.querySelector('#chatPrivacyIndicator').focus();true`); await fx.enter(); await fx.resize(1440,1000);
    t.ok(await fx.waitForEval(`!document.querySelector('.popover') && document.querySelector('#stab-security').classList.contains('active') && !document.querySelector('#privacyTestRules').disabled`), 'MENU keyboard activation closes the existing popover and opens privacy settings');
    await fx.evaluate(`document.querySelector('#privacyTechnical').click();true`);
    const externalRules = [...custom, { id: 'external-update', kind: 'literal', category: 'INTERNAL', value: 'SYNTHETIC-EXTERNAL-ONLY' }];
    await fx.request('POST', '/api/privacy/settings', { mode: 'enhanced', technical: false, rules: externalRules });
    const conflictDisk = fs.readFileSync(path.join(fx.home, 'config.json'), 'utf8');
    await fx.evaluate(`document.querySelector('#privacySave').click();true`);
    t.ok(await fx.waitForEval(`document.querySelector('#privacyStatus').textContent.includes('其他操作更新') && document.querySelector('#privacyTechnical').checked && document.querySelector('#privacyPending').dataset.dirty==='true' && document.querySelector('#privacySave').disabled && !document.querySelector('#privacyReload').disabled`), 'UX6 stale saves preserve the user draft and require an explicit reload before another save');
    t.ok(fs.readFileSync(path.join(fx.home, 'config.json'), 'utf8') === conflictDisk, 'UX6b rejected stale browser save cannot replace the newer policy');
    await fx.evaluate(`document.querySelector('#privacyReload').click();true`);
    t.ok(await fx.waitForEval(`document.querySelector('#privacyRules').value.includes('external-update') && !document.querySelector('#privacyTechnical').checked && document.querySelector('#privacyPending').dataset.dirty==='false' && !document.querySelector('#privacyTestRules').disabled`), 'UX6c explicit discard reloads the authoritative policy and exits stale editing state');
    await fx.evaluate(`(() => {const original=window.fetch;window.failPrivacyRefresh=true;window.fetch=function(input,init){if(window.failPrivacyRefresh && String(input).endsWith('/api/privacy/settings') && (!init?.method || init.method==='GET')){window.failPrivacyRefresh=false;return Promise.reject(new Error('synthetic settings refresh failure'));}return original.apply(this,arguments);};document.querySelector('#privacyTechnical').click();document.querySelector('#privacySave').click();return true;})()`);
    t.ok(await fx.waitForEval(`document.querySelector('#privacyStatus').textContent.includes('已保存') && document.querySelector('#privacyStatus').textContent.includes('刷新未完成') && document.querySelector('#privacySavedSummary').dataset.mode==='unknown' && document.querySelector('#privacyLevel-enhanced').disabled && document.querySelector('#privacySave').disabled && !document.querySelector('#privacyReload').disabled`), 'UX9 a committed save with failed refresh reports saved-but-unverified and disables editing without showing an old effective summary');
    t.ok(JSON.parse(fs.readFileSync(path.join(fx.home, 'config.json'), 'utf8')).privacyTechnicalV1 === true, 'UX9b the save really committed despite its separate refresh failure');
    await fx.evaluate(`document.querySelector('#privacyReload').click();true`);
    t.ok(await fx.waitForEval(`document.querySelector('#privacyTechnical').checked && !document.querySelector('#privacyLevel-enhanced').disabled && document.querySelector('#privacySavedSummary').dataset.mode==='enhanced'`), 'UX9c explicit reload recovers the authoritative effective state');
    await fx.evaluate(`document.querySelector('#privacyTechnical').click();document.querySelector('#privacySave').click();true`);
    t.ok(await fx.waitForEval(`document.querySelector('#privacyStatus').textContent.includes('已保存') && !document.querySelector('#privacyTechnical').checked && !document.querySelector('#privacyTestRules').disabled`), 'UX9d a later normal save remains usable after refresh recovery');
    t.ok(await fx.evaluate(`!document.querySelector('#privacyNativeProvider') && !document.querySelector('#privacyUseNative') && !document.querySelector('#privacyCompatibility select,#privacyCompatibility button') && document.querySelector('#privacyCompatibility').textContent.includes('所有服务商') && privacyModelWrites.length===0`), 'P4-2 privacy settings explain automatic coverage without a provider picker, extra model action or model mutation request');
    await fx.evaluate(`document.querySelector('#privacyCompatibility').open=true;document.querySelector('#privacyCompatibility').scrollIntoView({block:'start'});true`);
    fs.writeFileSync(path.join(shots,'privacy-automatic-provider-coverage.png'),await fx.screenshot());
    t.ok(modelSelection(JSON.parse(fs.readFileSync(path.join(fx.home, 'config.json'), 'utf8'))) === modelSelection(selectionBefore), 'P4-3 editing, trying and saving privacy settings never changes the selected provider or native engine route');
    await fx.evaluate(`document.querySelector('#settingsModal [data-close-modal]').click();true`);
    const previousSession = await fx.evaluate('window.state.currentSession?.id || ""');
    await fx.evaluate(`document.querySelector('#newSessionBtn').click();true`);
    const id = await fx.waitForEval(`window.state.currentSession?.id && window.state.currentSession.id!==${JSON.stringify(previousSession)} && !window.state.streaming ? window.state.currentSession.id : null`);
    t.ok(!!id, 'A5 the actual new-session control creates an isolated provider-A conversation');
    const sendText = async message => {
      if (!await fx.waitForEval(`document.querySelector('#sendBtn') && !document.querySelector('#promptInput').disabled && !window.state.streaming ? 1 : null`)) throw Error('display_composer_ready');
      await fx.evaluate(`(() => {const input=document.querySelector('#promptInput');input.value=${JSON.stringify(message)};input.dispatchEvent(new Event('input',{bubbles:true}));const send=document.querySelector('#sendBtn');if(send.disabled)throw Error('display_send_disabled');send.click();return true;})()`);
    };
    const visibleEcho = `(() => {const text=[...document.querySelectorAll('#messages .message.assistant')].map(row=>row.innerText).join('\\n');const begin=text.lastIndexOf('MODEL_ECHO_BEGIN'),end=text.indexOf('MODEL_ECHO_END',begin);if(begin<0||end<0)return false;const reply=text.slice(begin,end);return reply.includes(${JSON.stringify(email)}) && reply.includes(${JSON.stringify(phone)}) && !reply.includes('[[RUYI_PVT:');})()`;
    await sendText('Read contact.txt for user fixture-user@example.test and write its email into restored.txt. Then repeat the contact email and phone.');
    t.ok(await fx.waitForEval(`!window.state.streaming && ${visibleEcho}`), 'DISPLAY1 actual streamed assistant reference fragments render the original synthetic email and phone for the user');
    await fx.evaluate(`document.querySelector('#messages .message.assistant:last-child')?.scrollIntoView({block:'end'});true`);
    fs.writeFileSync(path.join(shots,'privacy-readable-stream-reply.png'),await fx.screenshot());
    t.ok(!!echoProof.email && !!echoProof.phone && !echoProof.email.includes(email) && !echoProof.phone.includes(phone), 'DISPLAY2 the controlled provider emitted legal opaque references rather than original contact values');
    const actual = fs.existsSync(path.join(fx.work, 'restored.txt')) ? fs.readFileSync(path.join(fx.work, 'restored.txt'), 'utf8') : '';
    t.ok(actual === 'Contact: ' + email, 'A6 actual model-to-file-write execution restores the reference to the exact original value');
    const oldDisplayPage = await fx.evaluate('performance.timeOrigin'); await fx.cdp.send('Page.reload');
    t.ok(await fx.waitForEval(`performance.timeOrigin!==${JSON.stringify(oldDisplayPage)} && window.state?.currentSession?.id===${JSON.stringify(id)} && ${visibleEcho}`), 'DISPLAY3 browser refresh reconstructs the same readable original reply from persisted protected history');
    await fx.evaluate(`document.querySelector('#messages .message.assistant:last-child')?.scrollIntoView({block:'end'});true`);
    fs.writeFileSync(path.join(shots,'privacy-readable-refreshed-reply.png'),await fx.screenshot());
    await sendText('Verify the previous contact reply without changing any files.');
    t.ok(await fx.waitForEval(`!window.state.streaming && document.querySelector('#messages').innerText.includes('FOLLOWUP_VISIBLE_OK')`), 'DISPLAY4 the same conversation can make another actual model turn after refreshing its readable reply');
    const afterDisplay = requests.filter(body => body.stream === true).at(-1), afterDisplayWire = JSON.stringify(afterDisplay);
    t.ok(afterDisplayWire.includes(echoProof.email) && afterDisplayWire.includes(echoProof.phone) && !afterDisplayWire.includes(email) && !afterDisplayWire.includes(phone), 'DISPLAY5 the next captured model request retains opaque history and never receives browser-restored contact values');
    const wire = JSON.stringify(requests);
    t.ok(requests.length >= 4 && !wire.includes(email) && !wire.includes(phone) && !wire.includes(secret) && !wire.includes('fixture-user@example.test') && !wire.includes('EMP-1234'), 'A7 captured provider HTTP bodies conceal user data, builtins and worker-regex file-read matches');
    t.ok(wire.includes('[[RUYI_PVT:EMAIL:') && wire.includes('[[RUYI_PVT:CREDENTIAL:'), 'A8 file-read results reach the model as typed opaque references');
    const maps = fs.readdirSync(path.join(fx.home, 'privacy-scopes')).map(name => fs.readFileSync(path.join(fx.home, 'privacy-scopes', name), 'utf8')).join('');
    t.ok(!maps.includes(email) && !maps.includes(secret) && !maps.includes('[[RUYI_PVT:'), 'A9 physically persisted mapping files are encrypted');
    const coverage = await fx.request('GET', '/api/privacy/status');
    const expectedChannels={nativeText:true,managedMcpText:true,cli:false,standaloneMcp:false,authenticatedMcpText:true,media:false,serverTools:false};
    t.ok(coverage.json.channels.length===Object.keys(expectedChannels).length&&Object.entries(expectedChannels).every(([id,supported])=>coverage.json.channels.filter(row=>row.id===id&&row.supported===supported).length===1)&&coverage.json.nativeProviders.some(row=>row.id==='fake'), 'P4-1 exact coverage separates bounded authorized MCP text from refused unissued standalone, CLI, media and server-tool channels');
    const fixtureProvider = { id: 'fake', label: 'Fake', type: 'openai-compat', baseUrl: 'http://127.0.0.1:' + fx.providerPort, apiKey: 'browser-fixture-auth-only', model: 'fake-model', models: [{ id: 'fake-model', label: 'Fake' }] };
    const secondProvider = { ...fixtureProvider, id: 'fake-second', label: 'Fake second', apiKey: 'browser-fixture-second-auth-only', model: 'fake-second-model', models: [{ id: 'fake-second-model', label: 'Fake second' }] };
    const registered = await fx.request('POST','/api/config',{providers:[fixtureProvider,secondProvider]});
    const second = await fx.request('POST','/api/sessions',{title:'second native provider fixture',cwd:fx.work,engineRoute:{engine:'openai',providerId:'fake-second',model:'fake-second-model'}});
    const secondSession = second.json?.session || second.json;
    t.ok(registered.status===200 && secondSession?.engineRoute?.providerId==='fake-second', 'P4-4 a second real provider configuration is selected through the existing per-conversation model route');
    await fx.request('POST','/api/chat/stream',{sessionId:secondSession.id,message:'PROVIDER_B: Read contact.txt for synthetic-second-user@example.test and report completion.'},90000);
    const secondWire = requests.filter(body=>body.stream===true && body.model==='fake-second-model');
    t.ok(requests.some(body=>body.stream===true && body.model==='fake-model') && secondWire.length>=2 && secondWire.some(body=>body.messages?.some(message=>message.role==='tool')), 'P4-5 captured actual HTTP model fields prove both provider A and B executed, including B tool return');
    const secondPayload = JSON.stringify(secondWire);
    t.ok(secondPayload.includes('[[RUYI_PVT:EMAIL:') && secondPayload.includes('[[RUYI_PVT:CREDENTIAL:') && !secondPayload.includes(email) && !secondPayload.includes(phone) && !secondPayload.includes(secret) && !secondPayload.includes('synthetic-second-user@example.test'), 'P4-6 provider B automatically protects user and file-read values without any privacy-page provider selection');
    await fx.evaluate(`document.querySelector('#openSettingsBtn').click();document.querySelector('[data-stab="security"]').click();true`);
    if(!await fx.waitForEval(`!document.querySelector('#privacyPreview').disabled`))throw Error('privacy_panel_after_display_turn');
    const exported = await fx.request('POST', '/api/privacy/backup/export', { password: 'fixture-password-123' });
    const backup = exported.json?.backup;
    t.ok(exported.status === 200 && typeof backup === 'string' && !backup.includes(secret), 'B1 encrypted recovery package exports via production HTTP');
    const before = fs.readFileSync(path.join(fx.home, 'config.json'), 'utf8');
    const wrong = await fx.request('POST', '/api/privacy/backup/preview', { backup, password: 'wrong-password' });
    t.ok(wrong.status === 409 && fs.readFileSync(path.join(fx.home, 'config.json'), 'utf8') === before, 'B2 wrong recovery password leaves the current configuration byte-for-byte unchanged');
    const preview = await fx.request('POST', '/api/privacy/backup/preview', { backup, password: 'fixture-password-123' });
    const ticket = preview.json?.ticket;
    t.ok(preview.status === 200 && !!ticket && !JSON.stringify(preview.json).includes('apiKey'), 'B3 preview returns a short-lived ticket and non-secret summary');
    const restored = await fx.request('POST', '/api/privacy/backup/import', { ticket });
    const replay = await fx.request('POST', '/api/privacy/backup/import', { ticket });
    t.ok(restored.json?.ok && replay.status === 409 && !fs.existsSync(path.join(fx.home, 'credential-import-v1.json')), 'B4 restore commits once, consumes the ticket and removes its encrypted journal');
    await fx.evaluate(`(() => { if(!document.querySelector('#privacyBackup').open)document.querySelector('#privacyBackup summary').click();const transfer = new DataTransfer(); transfer.items.add(new File([${JSON.stringify(backup)}], 'fixture-recovery.json', { type: 'application/json' })); document.querySelector('#privacyBackupFile').files = transfer.files; document.querySelector('#privacyPassword').value = 'fixture-password-123'; document.querySelector('#privacyPreview').click(); return true; })()`);
    t.ok(await fx.waitForEval(`!document.querySelector('#privacyRestore').disabled && document.querySelector('#privacyRecoveryPreview').textContent.includes('Fake') && document.querySelector('#privacyPassword').value === ''`), 'B5a browser file import unlocks and renders the recovery preview without retaining the password');
    await fx.evaluate(`document.querySelector('#privacyPassword').value='changed';document.querySelector('#privacyPassword').dispatchEvent(new Event('input',{bubbles:true}));true`);
    t.ok(await fx.evaluate(`document.querySelector('#privacyRestore').disabled && !document.querySelector('#privacyRecoveryPreview').textContent`), 'B5a1 editing the password invalidates the old restore ticket immediately');
    await fx.evaluate(`(() => { const transfer = new DataTransfer(); transfer.items.add(new File([${JSON.stringify(backup)}], 'fixture-recovery.json', { type: 'application/json' })); document.querySelector('#privacyBackupFile').files = transfer.files; document.querySelector('#privacyBackupFile').dispatchEvent(new Event('change',{bubbles:true})); document.querySelector('#privacyPassword').value = 'fixture-password-123'; document.querySelector('#privacyPreview').click(); return true; })()`);
    t.ok(await fx.waitForEval(`!document.querySelector('#privacyRestore').disabled && document.querySelector('#privacyPassword').value === ''`), 'B5a2 replacement input requires a fresh successful unlock before restore');
    await fx.evaluate(`document.querySelector('#privacyRestore').click(); true`);
    t.ok(await fx.waitForEval(`document.querySelector('#privacyStatus').textContent.includes('已恢复') && document.querySelector('#privacyRestore').disabled`), 'B5b browser confirmation restores the previewed package and disables ticket replay');
    await fx.evaluate(`document.querySelector('#privacyPassword').value='fixture-password-123'; document.querySelector('#privacyExport').click(); true`);
    t.ok(await fx.waitForEval(`document.querySelector('#privacyStatus').textContent.includes('已导出') && document.querySelector('#privacyPassword').value === ''`), 'B5 browser export clears the password and completes without exposing credentials');
    t.ok(fx.exceptions.length === 0, 'B6 privacy panel and production turn produce no uncaught browser exception');
    fs.writeFileSync(path.join(fx.home, 'config.json'), '{"broken":');
    const recoveryStatus = await fx.request('GET', '/api/privacy/status');
    t.ok(recoveryStatus.json?.recoveryRequired === true, 'H1 automatic previous-config recovery pauses external traffic pending policy confirmation');
    const oldPage = await fx.evaluate('performance.timeOrigin');
    await fx.cdp.send('Page.reload');
    t.ok(await fx.waitForEval(`performance.timeOrigin !== ${JSON.stringify(oldPage)} && document.readyState === 'complete' && window.state?.config?.configSchema && typeof document.querySelector('#lensSeg [data-lens]')?.onclick === 'function' && !!document.querySelector('#privacyMode')`), 'H2 real browser reloads recovered settings');
    await fx.evaluate(`document.querySelector('#openSettingsBtn').click(); document.querySelector('[data-stab="security"]').click(); true`);
    t.ok(await fx.waitForEval(`document.querySelector('#privacyPolicyRecoveryNotice') && !document.querySelector('#privacyPolicyRecoveryNotice').hidden && !document.querySelector('#privacySave').disabled`), 'H3 security panel explains the unconfirmed policy and paused channels');
    await fx.evaluate(`document.querySelector('#privacySave').click(); true`);
    t.ok(await fx.waitForEval(`document.querySelector('#privacyPolicyRecoveryNotice').hidden && document.querySelector('#privacyStatus').textContent.includes('已保存')`), 'H4 explicit privacy save confirms the recovered policy and clears the notice');
    t.ok((await fx.request('GET', '/api/privacy/status')).json.recoveryRequired === false, 'H5 confirmed policy becomes healthy through the production API');
    const activeDisable = await fx.request('POST', '/api/privacy/encryption', { enabled: false, confirmPlaintext: true });
    t.ok(activeDisable.status === 409 && activeDisable.json?.error?.code === 'privacy.encryption_required', 'E1 active privacy prevents disabling its encrypted reference storage');
    const off = await fx.request('POST', '/api/privacy/settings', { mode: 'off', technical: false, rules: [] });
    t.ok(off.status === 200, 'E2 privacy can be explicitly disabled through the authenticated API');
    const encryptedBefore = fs.readFileSync(path.join(fx.home, 'config.json'), 'utf8');
    const unconfirmed = await fx.request('POST', '/api/privacy/encryption', { enabled: false });
    t.ok(unconfirmed.status === 409 && fs.readFileSync(path.join(fx.home, 'config.json'), 'utf8') === encryptedBefore, 'E3 disabling credential encryption requires explicit plaintext confirmation and leaves config unchanged');
    const plaintext = await fx.request('POST', '/api/privacy/encryption', { enabled: false, confirmPlaintext: true });
    const plainConfig = JSON.parse(fs.readFileSync(path.join(fx.home, 'config.json'), 'utf8'));
    t.ok(plaintext.status === 200 && plainConfig.credentialEncryptionV1 === false && !plainConfig.credentialRefsV1 && plainConfig.providers[0].apiKey === 'browser-fixture-auth-only', 'E4 confirmed disable writes usable plaintext credentials through the actual protected route');
    const unauthEncryption = await fetch('http://127.0.0.1:' + fx.appPort + '/api/privacy/encryption', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"enabled":true}' });
    t.ok(unauthEncryption.status === 403, 'E5 credential encryption administration requires authentication');
    const reenabled = await fx.request('POST', '/api/privacy/encryption', { enabled: true });
    const protectedConfig = fs.readFileSync(path.join(fx.home, 'config.json'), 'utf8');
    t.ok(reenabled.status === 200 && !protectedConfig.includes('browser-fixture-auth-only') && JSON.parse(protectedConfig).credentialEncryptionV1 === true, 'E6 re-enabling encryption migrates credentials without changing their execution value');
  } catch (error) { t.fail('fixture failure: ' + String(error.code || error.message || 'unknown').slice(0, 180)); }
  finally { if (fx) await fx.close(); t.done(); }
}
main();
