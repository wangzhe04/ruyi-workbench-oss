#!/usr/bin/env node
'use strict';
require('./lib/self-isolate-home.js'); // 直跑时家目录自隔离(见 lib 头注)
// 128f-⑭(用户 2026-09-19:「当前前端并没有语音输入和语音转文字的入口」;拍板 A:未配置也显示,点它去设置里开启)。
//
// 修前:输入框麦克风只在「语音识别配好」时才建节点;设置页「语音识别」那一栏只在某个模型被标成可语音识别时才出现 ——
// 而界面上没有任何地方能标它(只能手改 config.json)。一台正常装好的机器上,语音入口一个都看不见。
// 判据(真服务 ＋ 无头浏览器;夹具的服务商只有一个聊天模型,没有任何可语音识别的模型):
//   V1 没配语音识别:两个视角的输入框里都有一枚待开启的麦克风(data-state="setup"),提示说清「还没开启、点这里去设置」。
//   V2 点工作台那一枚:设置页打开、落在「服务商」页签、「语音识别」那一栏在(无候选也渲染),焦点落在「模型名」输入框。
//   V3 在那一栏里选服务商、填模型名、点「添加并启用」:配置里那个服务商多了一条带 asr 能力的模型、语音识别选中了它;
//      【密钥没被冲掉】(整份 providers 回写要经服务端的掩码合并 —— 解密磁盘引用后核对精确原值)。
//   V4 不用重载:两个视角的麦克风都从待开启变成能录(data-state="idle");设置页那一栏变成选择器且选中了它。
//   V5 选择器切回「不启用」:两枚麦克风回到待开启(修前是整个拆掉)。
// 判定行:`VOICE SETUP BROWSER E2E: ALL PASS`。
const fs = require('fs');
const path = require('path');
const { startBrowserFixture, sleep } = require('./lib/browser-fixture');

let fail = 0;
const ok = (condition, label) => {
  if (condition) console.log('PASS ' + label);
  else { fail += 1; console.log('FAIL ' + label); }
};
const ZH = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'ruyi-workbench', 'app', 'public', 'locales', 'zh-CN.json'), 'utf8'));

(async () => {
  let fx = null, configReader = null;
  try {
    fx = await startBrowserFixture({ ok, prefix: 'ruyi-voice-setup-', width: 1400, height: 900, config: { newLook: false, credentialEncryptionV1: process.platform === 'win32' } });
    const mic = id => fx.evaluate(`(() => { const b = document.getElementById(${JSON.stringify(id)});
      return b ? { state: b.dataset.state || '', title: b.title || '', label: b.getAttribute('aria-label') || '', pressed: b.getAttribute('aria-pressed') } : null; })()`);
    const waitMic = (id, state) => fx.waitForEval(`(() => { const b = document.getElementById(${JSON.stringify(id)}); return b && b.dataset.state === ${JSON.stringify(state)} ? 1 : null; })()`, 150);

    /* ── V1 两个视角都有待开启的麦克风 ── */
    ok(Boolean(await fx.setLens('classic')), 'V0 工作台视角');
    ok(Boolean(await waitMic('composerVoiceBtn', 'setup')), 'V1a 工作台输入框里有一枚待开启的麦克风(data-state="setup")');
    const wb = await mic('composerVoiceBtn');
    ok(Boolean(wb) && wb.title === ZH['composer.voice.setupHint'] && wb.label === ZH['composer.voice.label'] && wb.pressed === 'false',
      `V1b 提示说清「还没开启、点这里去设置」,可访问名仍是「语音输入」(实测 ${JSON.stringify(wb)})`);
    ok(Boolean(await fx.setLens('steward')), 'V1c 管家视角');
    ok(Boolean(await waitMic('stewardComposerVoice', 'setup')), 'V1d 管家输入框里也有一枚待开启的麦克风');
    ok(Boolean(await fx.setLens('classic')), 'V1e 回到工作台视角');

    /* ── V2 点它 → 设置页落在语音识别那一栏 ── */
    await fx.evaluate(`(document.getElementById('composerVoiceBtn').click(), true)`);
    const landed = await fx.waitForEval(`(() => {
      const modal = document.getElementById('settingsModal');
      const tab = document.getElementById('stab-voice');
      const block = document.querySelector('#stab-voice .asr-settings');
      const visible = node => Boolean(node && node.getClientRects().length && getComputedStyle(node).visibility !== 'hidden');
      if (!visible(modal) || !visible(tab) || !block) return null;
      const active = document.activeElement;
      return { focused: active ? active.className : '', text: block.textContent, hasAdd: Boolean(block.querySelector('.asr-add-provider') && block.querySelector('.asr-add-model') && block.querySelector('.asr-add-btn')) };
    })()`, 150);
    ok(Boolean(landed) && landed.hasAdd && landed.text.includes(ZH['settings.asr.none']),
      `V2 设置页打开、落在「语音识别」页签(2026-10 起独立成页),「语音识别」那一栏无候选也在,带添加口(实测 ${JSON.stringify(landed && { hasAdd: landed.hasAdd, focused: landed.focused })})`);
    ok(Boolean(landed) && /asr-add-model/.test(landed.focused), `V2b 焦点落在「模型名」输入框(实测 activeElement.className=${landed && landed.focused})`);

    /* ── V3 添加并启用 ── */
    configReader = await require('./lib/privacy-backup-fixture').createConfigRecoveryReader(fx.home);
    const before = configReader.recover(JSON.parse(fs.readFileSync(path.join(fx.home, 'config.json'), 'utf8')));
    const keyBefore = ((before.providers || []).find(p => p && p.id === 'fake') || {}).apiKey;
    // 134(4ecd1ed) 起「模型名」是统一下拉,只能选服务商目录里有的:先像「刷新模型清单」那样把 fake-asr 发布进 fake 的目录,再选它。
    await fx.evaluate(`(async () => { const m = await import('/js/model-catalog.js');
      m.publishProviderModels(window.state.config.providers.find(p => p.id === 'fake'), [{ id: 'fake-asr' }]); return true; })()`);
    await fx.evaluate(`(() => {
      const block = document.querySelector('#stab-voice .asr-settings');
      block.querySelector('.asr-add-provider').value = 'fake';
      const input = block.querySelector('.asr-add-model');
      input.value = 'fake-asr';
      block.querySelector('.asr-add-btn').click();
      return true;
    })()`);
    const saved = await fx.waitForEval(`(() => { const c = window.state && window.state.config; return c && c.asrProviderId === 'fake' && c.asrModel === 'fake-asr' ? 1 : null; })()`, 150);
    const rawDisk = JSON.parse(fs.readFileSync(path.join(fx.home, 'config.json'), 'utf8'));
    const disk = configReader.recover(rawDisk);
    const fake = (disk.providers || []).find(p => p && p.id === 'fake') || {};
    const asrModel = (fake.models || []).find(m => m && typeof m === 'object' && m.id === 'fake-asr');
    ok(Boolean(saved) && disk.asrProviderId === 'fake' && disk.asrModel === 'fake-asr' && Boolean(asrModel) && Array.isArray(asrModel.caps) && asrModel.caps.includes('asr'),
      `V3 添加并启用:盘上 config.json 里服务商多了一条带 asr 能力的模型、语音识别选中了它(实测 asr=${disk.asrProviderId}/${disk.asrModel} 模型 ${JSON.stringify(asrModel)})`);
    ok(Boolean(keyBefore) && fake.apiKey === keyBefore, 'V3b 整份服务商回写后,持久凭据解密仍为逐字相同的原值');
    if (process.platform === 'win32') {
      const physicalFiles = ['config.json', 'config.json.prev', 'credential-vault-v1.json'].filter(name => fs.existsSync(path.join(fx.home, name)));
      const rawFake = (rawDisk.providers || []).find(provider => provider.id === 'fake');
      ok(rawDisk.credentialRefsV1?.version === 1 && rawFake?.apiKey === '' && physicalFiles.every(name => !fs.readFileSync(path.join(fx.home, name), 'utf8').includes(keyBefore)), 'V3b1 Windows 主配置、备份及凭据库使用密文引用,不含原密钥明文');
    }
    ok((fake.models || []).some(m => (m && typeof m === 'object' ? m.id : m) === 'fake-model'), 'V3c 原来那个聊天模型还在');

    /* ── V4 不用重载,两枚麦克风都能录了 ── */
    ok(Boolean(await waitMic('composerVoiceBtn', 'idle')), `V4a 工作台那一枚当场变成能录(实测 ${JSON.stringify(await mic('composerVoiceBtn'))})`);
    const select = await fx.waitForEval(`(() => { const s = document.querySelector('#stab-voice .asr-settings .asr-select'); return s && s.value && s.value.includes('fake-asr') ? 1 : null; })()`, 100);
    ok(Boolean(select), '设置页那一栏变成选择器、选中了刚添加的模型'.replace(/^/, 'V4b '));
    // V4d（用户 2026-09-20 实报「保存了语音模型后，再点保存会消失」）：添加之后设置弹窗还开着，再点底部「保存」。
    // 修前底部保存把【没并进这次添加的旧草稿】整份盖回去，caps:['asr'] 被抹掉、选择器回落成无候选。
    await fx.evaluate(`(() => { document.getElementById('saveConfigBtn').click(); return true; })()`);
    await sleep(1500);
    const disk2 = JSON.parse(fs.readFileSync(path.join(fx.home, 'config.json'), 'utf8'));
    const kept = (((disk2.providers || []).find(p => p && p.id === 'fake') || {}).models || []).find(m => m && typeof m === 'object' && m.id === 'fake-asr');
    ok(Boolean(kept) && Array.isArray(kept.caps) && kept.caps.includes('asr') && disk2.asrModel === 'fake-asr',
      `V4d 添加后再点底部「保存」,那条语音模型还在(实测 ${JSON.stringify(kept)} asrModel=${disk2.asrModel})`);
    await fx.evaluate(`(() => { document.dispatchEvent(new CustomEvent('ruyi:open-voice-settings')); return true; })()`);
    ok(Boolean(await fx.waitForEval(`(() => { const s = document.querySelector('#stab-voice .asr-settings .asr-select'); return s && s.value && s.value.includes('fake-asr') ? 1 : null; })()`, 100)),
      'V4e 再打开设置,选择器里仍选中它');
    await fx.escape();
    ok(Boolean(await fx.setLens('steward')) && Boolean(await waitMic('stewardComposerVoice', 'idle')), 'V4c 管家那一枚也当场变成能录');

    /* ── V5 切回「不启用」→ 回到待开启(不是拆掉) ── */
    ok(Boolean(await fx.setLens('classic')), 'V5a 回到工作台');
    // 能录态点麦克风是开始录音(无头环境没有假麦克风),这里直接派「去语音识别设置」那一帧打开设置页。
    await fx.evaluate(`(() => { document.dispatchEvent(new CustomEvent('ruyi:open-voice-settings')); return true; })()`);
    await sleep(300);
    const offed = await fx.evaluate(`(() => { const s = document.querySelector('#stab-voice .asr-settings .asr-select'); if (!s) return false; s.value = ''; s.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
    ok(offed, 'V5b 设置页选择器切到「不启用」');
    ok(Boolean(await waitMic('composerVoiceBtn', 'setup')), `V5 麦克风回到待开启、没被拆掉(实测 ${JSON.stringify(await mic('composerVoiceBtn'))})`);

    /* ── V6(59 号文)语音词库:同一页签里,上面几栏之后;存个人词、开关内置表、看内置表;重画上面几栏不冲掉没存的字 ── */
    const lexPath = path.join(fx.home, 'voice-lexicon.json');
    const lexDisk = () => { try { return JSON.parse(fs.readFileSync(lexPath, 'utf8')); } catch { return null; } };
    const lex = await fx.waitForEval(`(() => {
      const block = document.querySelector('#stab-voice .asr-lexicon');
      const settings = document.querySelector('#stab-voice .asr-settings');
      if (!block || !settings) return null;
      const count = block.querySelector('.asr-lexicon-count');
      if (!count || !count.textContent) return null;
      return { after: settings.nextElementSibling === block, count: count.textContent, base: block.querySelector('.asr-lexicon-base input').checked,
        baseText: block.querySelector('.asr-lexicon-base span').textContent, text: block.querySelector('.asr-lexicon-text').value };
    })()`, 100);
    ok(Boolean(lex) && lex.after && lex.count === ZH['settings.asrLexicon.count.other'].replace('{{count}}', '0') && lex.base === true && lex.text === '' && /\d{3}/.test(lex.baseText),
      `V6a 语音词库一块挂在上面几栏之后:个人词空、计数 0、内置表开着并报条数(实测 ${JSON.stringify(lex)})`);
    await fx.evaluate(`(() => {
      const area = document.querySelector('#stab-voice .asr-lexicon-text');
      area.value = 'HB360 = 爱趣比三六零\\n如意 = 如艺, 如一\\n???';
      area.dispatchEvent(new Event('input', { bubbles: true }));
      document.querySelector('#stab-voice .asr-lexicon-save').click();
      return true;
    })()`);
    const savedLex = await fx.waitForEval(`(() => { const c = document.querySelector('#stab-voice .asr-lexicon-count'); return c && c.textContent === ${JSON.stringify(ZH['settings.asrLexicon.count.other'].replace('{{count}}', '2'))} ? 1 : null; })()`, 100);
    const d1 = lexDisk();
    ok(Boolean(savedLex) && d1 && Object.keys(d1.terms).join() === 'hb360,如意' && d1.terms['如意'].heard.join() === '如艺,如一',
      `V6b 点「保存词库」:盘上 voice-lexicon.json 两条、计数变 2、认不出的那行跳过(实测 ${JSON.stringify(d1 && d1.terms)})`);
    ok((await fx.evaluate(`document.querySelector('#stab-voice .asr-lexicon-text').value`)) === 'HB360 = 爱趣比三六零\n如意 = 如艺, 如一', 'V6c 文本框换成服务端规整后的那一份');
    await fx.evaluate(`(() => { const b = document.querySelector('#stab-voice .asr-lexicon-base input'); b.click(); return true; })()`);
    ok(Boolean(await fx.waitForEval(`(() => { const b = document.querySelector('#stab-voice .asr-lexicon-base input'); return b && !b.disabled && !b.checked ? 1 : null; })()`, 100)) && (lexDisk() || {}).base === false,
      'V6d 内置表开关选中即存:盘上 base:false');
    await fx.evaluate(`(() => { document.querySelector('#stab-voice .asr-lexicon-view-base').click(); return true; })()`);
    const baseList = await fx.waitForEval(`(() => { const pre = document.querySelector('#stab-voice .asr-lexicon-base-list'); return pre && !pre.hidden && pre.textContent.includes('debug = 低报') ? pre.textContent.length : null; })()`, 100);
    ok(Boolean(baseList) && baseList > 2000, `V6e 「查看内置词表」展开只读全文(实测 ${baseList} 字)`);
    // 没存的字不被重画冲掉:打开「去语音识别设置」会重画上面几栏(renderAsrSettings),词库一块只建一次、文本框动过就不从服务端重读
    await fx.evaluate(`(() => { const area = document.querySelector('#stab-voice .asr-lexicon-text'); area.value += '\\n还没存的词'; area.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
    await fx.evaluate(`(() => { document.dispatchEvent(new CustomEvent('ruyi:open-voice-settings')); return true; })()`);
    await sleep(600);
    const kept2 = await fx.evaluate(`(() => ({ n: document.querySelectorAll('#stab-voice .asr-lexicon').length, text: document.querySelector('#stab-voice .asr-lexicon-text').value }))()`);
    ok(kept2.n === 1 && kept2.text.endsWith('还没存的词'), `V6f 重画上面几栏不冲掉没存的字、词库一块只有一份(实测 ${JSON.stringify(kept2)})`);
    ok(!fs.readFileSync(path.join(__dirname, '..', 'ruyi-workbench', 'app', 'public', 'index.html'), 'utf8').includes('asr-lexicon'), 'V6g index.html 零静态词库标记');

    ok(fx.exceptions.length === 0, `V9 页面没有未捕获异常(${fx.exceptions.slice(0, 3).join(' | ') || '无'})`);
  } catch (error) {
    fail += 1;
    console.log('FAIL 未捕获异常:' + (error && error.stack || error));
  } finally {
    configReader?.close();
    if (fx) await fx.close({ keepRoot: false });
  }
  console.log(fail === 0 ? 'VOICE SETUP BROWSER E2E: ALL PASS' : `VOICE SETUP BROWSER E2E: FAILURES ${fail}`);
  process.exit(fail === 0 ? 0 : 1);
})();
