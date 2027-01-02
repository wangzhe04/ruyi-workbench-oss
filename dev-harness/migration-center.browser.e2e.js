#!/usr/bin/env node
'use strict';
require('./lib/self-isolate-home.js'); // 直跑时家目录自隔离(见 lib 头注);工作台另由公共夹具起在它自己的临时家里
// W2 迁移中心的前端那一半(真浏览器;公共夹具 lib/browser-fixture 起工作台 + 无头 Edge)。
// 现场:夹具的临时家里放一份 ~/.claude/CLAUDE.md(服务起来之后放 —— 由 scan 的自动同步导入,也就有了「没看过」的候选)。
// 判据:
//   M1 迁移区块挂进设置「迁移中心」页签:#stab-migration 里有 #migrationCenter(2026-10 起独立成页;运行时追加)
//   M2 首启卡在工作台视角出现(非模态,不抢焦点)
//   M3 切到管家视角,同一张卡仍然看得见(两个视角都出)
//   M4 「以后再说」→ 卡消失;服务端记了「看过了」(scan.prompt.show=false)
//   M5 刷新页面后卡不再出现
//   M6 打开设置 → 迁移中心页签:区块渲染出 claude-md 那一行,状态「已导入」;老版本一栏说「没有发现」
//   M7 整个过程页面零未捕获异常
//   M8 (W8)技能组:~/.claude/skills/w8-browser-skill 一行默认不勾、「复制到如意」禁用;勾上 → 可点;点了 → 行状态
//      变「已复制到如意」、结果就地显示(带撤销)、注册表里来源 user 且 copiedFrom=claude-code
// 判定行:`MIGRATION CENTER BROWSER E2E: ALL PASS`。
const fs = require('fs');
const path = require('path');
const { startBrowserFixture, sleep } = require('./lib/browser-fixture');

let fail = 0;
const ok = (condition, label) => {
  if (condition) console.log('PASS ' + label);
  else { fail += 1; console.log('FAIL ' + label); }
};

const CARD = `(() => { const c = document.querySelector('#migrationCardHost .migration-card'); if (!c) return null;
  const r = c.getBoundingClientRect(); const cs = getComputedStyle(c);
  return r.width > 0 && r.height > 0 && cs.display !== 'none' && cs.visibility !== 'hidden' ? { w: Math.round(r.width), focusInside: c.contains(document.activeElement) } : null; })()`;

(async () => {
  let fx = null;
  try {
    fx = await startBrowserFixture({
      ok, prefix: 'ruyi-migration-', width: 1280, height: 860,
      config: { newLook: false, uiMode: 'pro' },
      prepare: async f => {
        fs.mkdirSync(path.join(f.home, '.claude'), { recursive: true });
        fs.writeFileSync(path.join(f.home, '.claude', 'CLAUDE.md'), '# 我的规矩\n\nBROWSER_CLAUDE_MD_MARKER 回答一律用中文\n', 'utf8');
        fs.mkdirSync(path.join(f.home, '.claude', 'skills', 'w8-browser-skill'), { recursive: true });
        fs.writeFileSync(path.join(f.home, '.claude', 'skills', 'w8-browser-skill', 'SKILL.md'), '---\nname: w8-browser-skill\ndescription: W8 浏览器件\n---\n', 'utf8');
      },
    });
    const zh = await fx.evaluate(`(async () => (await fetch('/locales/zh-CN.json')).json())()`);

    const mounted = await fx.waitForEval(`(() => { const p = document.getElementById('stab-migration'); const m = document.getElementById('migrationCenter');
      return p && m && p.contains(m) ? 1 : null; })()`, 200);
    ok(Boolean(mounted), 'M1 #migrationCenter 挂进设置「迁移中心」页签 #stab-migration');

    await fx.setLens('classic');
    const card = await fx.waitForEval(CARD, 400);
    ok(Boolean(card) && card.focusInside === false, 'M2 工作台视角出现首启卡(非模态、没抢焦点)' + (card ? '' : ' → 没出现'));
    const title = await fx.evaluate(`(document.querySelector('#migrationCardHost .quiet-card-title') || {}).textContent || ''`);
    ok(title === zh['migration.card.title'], `M2b 卡片标题是「${zh['migration.card.title']}」(实「${title}」)`);

    await fx.setLens('steward');
    await sleep(300);
    ok(Boolean(await fx.evaluate(CARD)), 'M3 切到管家视角,首启卡仍然看得见');

    await fx.evaluate(`(document.querySelector('#migrationCardHost [data-migration-card="later"]') || { click() {} }).click(), true`);
    const gone = await fx.waitForEval(`document.querySelector('#migrationCardHost .migration-card') ? null : 1`, 200);
    ok(Boolean(gone), 'M4 点「以后再说」卡片消失');
    let seen = false;
    for (let i = 0; i < 50 && !seen; i++) {
      const r = await fx.request('GET', '/api/migration/scan');
      seen = Boolean(r && r.json && r.json.prompt && r.json.prompt.show === false);
      if (!seen) await sleep(100);
    }
    ok(seen, 'M4b 服务端记了「看过了」(scan.prompt.show=false)');

    await fx.cdp.send('Page.reload', {});
    await sleep(800);
    await fx.waitForEval(`(() => window.state && window.state.config && document.getElementById('migrationCenter') ? 1 : null)()`, 400);
    await sleep(3000); // 首启卡的起跑延迟是 1.2 s + 一次 scan;等够它
    ok(!(await fx.evaluate(`Boolean(document.querySelector('#migrationCardHost .migration-card'))`)), 'M5 刷新后首启卡不再出现');

    await fx.setLens('classic');
    await fx.evaluate(`(document.getElementById('openSettingsBtn') || { click() {} }).click(), true`);
    await sleep(300);
    await fx.evaluate(`(document.querySelector('#settingsTabs button[data-stab="migration"]') || { click() {} }).click(), true`);
    const row = await fx.waitForEval(`(() => { const r = document.querySelector('#migrationCenter .migration-row-instruction[data-key="claude-md"]');
      const chip = r && r.querySelector('.migration-chip'); return chip ? { status: chip.dataset.status, text: chip.textContent } : null; })()`, 400);
    ok(row && row.status === 'imported' && row.text === zh['migration.status.imported'], 'M6 迁移中心页签里渲染出 claude-md 那一行,状态「已导入」' + (row ? '' : ' → 没渲染'));
    const noneText = await fx.evaluate(`(() => { const g = document.querySelector('#migrationCenter [data-group="packages"]'); return g ? g.textContent : ''; })()`);
    ok(noneText.includes(zh['migration.old.none']), 'M6b 老版本一栏如实说「没有发现」');

    // W8 技能「复制到如意」:默认不勾 → 按钮禁用;勾上 → 可点;点了 → 行状态变 copied,结果就地显示
    const SKROW = `document.querySelector('#migrationCenter .migration-row-skill[data-key="claude-code:w8-browser-skill"]')`;
    const COPYBTN = `document.querySelector('#migrationCenter [data-migration-action="copy-skills"]')`;
    const sk0 = await fx.waitForEval(`(() => { const r = ${SKROW}; const b = ${COPYBTN}; const cb = r && r.querySelector('input[type="checkbox"]');
      return r && b && cb ? { status: r.dataset.status, checked: cb.checked, disabled: b.disabled, hint: (document.querySelector('#migrationCenter [data-group="skills"]') || {}).textContent || '' } : null; })()`, 400);
    ok(sk0 && sk0.status === 'live' && sk0.checked === false && sk0.disabled === true, 'M8 技能行默认不勾,「复制到如意」按钮禁用' + (sk0 ? ' → ' + JSON.stringify({ ...sk0, hint: undefined }) : ' → 没渲染'));
    ok(sk0 && sk0.hint.includes(zh['migration.import.skillsHint']), 'M8b 技能组提示说清「直接读取」与「复制到如意」的区别');
    const sk1 = await fx.evaluate(`(() => { const cb = ${SKROW}.querySelector('input[type="checkbox"]'); cb.click(); return { checked: cb.checked, disabled: ${COPYBTN}.disabled }; })()`);
    ok(sk1 && sk1.checked === true && sk1.disabled === false, 'M8c 勾上之后按钮可点');
    await fx.evaluate(`(${COPYBTN}).click(), true`);
    const sk2 = await fx.waitForEval(`(() => { const r = ${SKROW}; const res = document.querySelector('#migrationCenter [data-migration-result="skills"]');
      return r && r.dataset.status === 'copied' && res ? { chip: (r.querySelector('.migration-chip') || {}).textContent || '', res: res.textContent, btn: ${COPYBTN}.disabled } : null; })()`, 400);
    ok(sk2 && sk2.chip === zh['migration.status.copied'] && sk2.btn === true, 'M8d 复制后行状态变「已复制到如意」,按钮回到禁用' + (sk2 ? '' : ' → 没变'));
    ok(sk2 && sk2.res.includes('w8-browser-skill') && Boolean(await fx.evaluate(`Boolean(document.querySelector('#migrationCenter [data-migration-action="undo-skill-copy"]'))`)),
      'M8e 结果就地显示(带「撤销这次复制」)');
    const skReg = await fx.request('GET', '/api/skills');
    ok(((skReg && skReg.json && skReg.json.skills) || []).some(s => s.id === 'w8-browser-skill' && s.source === 'user' && s.copiedFrom === 'claude-code'),
      'M8f 服务端确实落了副本(注册表里来源 user、copiedFrom=claude-code)');

    ok(fx.exceptions.length === 0, 'M7 页面零未捕获异常' + (fx.exceptions.length ? ' → ' + fx.exceptions.join(' | ') : ''));
  } catch (error) {
    fail += 1;
    console.log('FAIL 夹具/驱动异常: ' + ((error && error.stack) || error));
  } finally {
    if (fx) await fx.close();
  }
  console.log('\nMIGRATION CENTER BROWSER E2E: ' + (fail ? `FAIL (${fail})` : 'ALL PASS'));
  process.exitCode = fail ? 1 : 0;
})();
