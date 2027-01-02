#!/usr/bin/env node
'use strict';
require('./lib/self-isolate-home.js'); // 直跑时家目录自隔离（见 lib 头注）

// 真实浏览器 E2E：向导「选一个工作文件夹」这一步，原生选择器用不了时不许把人卡死（体验走查 #8）。
//
// 走查原话：「向导『选择文件夹』失败时没有任何反馈，也没有输入框可以手填。」非 Windows 下 /api/pick-folder
// 回 { ok:false, error:'原生文件夹选择器仅支持 Windows', hint:'请在文件夹输入框中直接粘贴完整路径' }，可向导
// 既没显示、也没有那个输入框；Windows 上 WinForms 起不来是同一条静默路径。
//
// 覆盖：
//   W1 这一步常驻一个手填框（知道路径的人直接粘贴更快）；
//   W2 点「选择文件夹」→ 选择器打不开 → 向导里就地出现一句 role=alert 的原因（服务端 hint 优先），
//      焦点落到手填框上；（Windows 上选择器是真的，这两条只在非 Windows 跑 —— 那里接口必然回 ok:false）
//   W3 粘贴一个带引号的完整路径、按「用这个文件夹」→ 成为默认工作文件夹（config.defaultWorkspace）、
//      向导里「当前：…」换成它、那句原因消失。
//   W4（走查 #7）默认工作文件夹就是整个用户目录时，这一步醒目提示，并给一枚「用一个专用文件夹」—— 点它建出
//      「如意工作区」并设成默认；
//   W5（走查 #10）向导走到第二步时，后面那几步（管家／文件夹／安全）不预先画成「已完成」；
//   W6（走查 #10）最后一步没有「退出引导」；整个向导的退出与服务商那一步的「这一步先跳过」说法分开；
//   W7（走查 U1）选文件夹不为它凭空建一条空线程；W8（走查 U11）本机服务那一支的步骤计数行不写「填入 API Key」。
//   W4d（2026-12 走查 P1）点「用一个专用文件夹」之后，首跑自动带进来、没人碰过的「整个用户目录」那一行从工作区清单里拿掉
//      （修前它照旧挂在第二行、读写执行全勾），状态行说一句在哪能加回来；W4e 之后再选别的文件夹，用户自己选过的那一行一个都不动；
//   W9（同上）设置页「工作区权限」清单的长路径从【中间】省略：开头与最后一级文件夹名都看得见，同一父目录下的两行不再一字不差；
//   W10（审查发现）向导走过之后，在设置页把整个用户目录加回来、设回默认（长得与首跑那一行一模一样），再从向导换专用文件夹：
//      那一行是用户亲手加的，原样留着（只在头一回走向导、还没选过任何文件夹时才拿掉首跑那一行）；
//   W11（第二轮审查发现）老用户（没有向导记录、从没用选择器挑过文件夹、家目录那一行是 to:10 迁移种的）已经有线程：
//      从向导换专用文件夹时那一行原样留着（有线程就不是首跑）。
// 判定行：`ONBOARDING WORKSPACE BROWSER E2E: ALL PASS`。
const fs = require('fs');
const path = require('path');
const { startBrowserFixture, sleep } = require('./lib/browser-fixture');

let fail = 0;
const ok = (c, l) => { if (c) console.log('PASS ' + l); else { fail++; console.log('FAIL ' + l); } };

(async () => {
  let fx = null;
  try {
    // 不给 defaultWorkspace：服务端缺省就是整个用户目录（夹具里 HOME＝fx.home）—— 与走查 #7 的现场一致。
    // 走查 P1：真首跑（盘上还没有 config.json）时服务端的 to:10 迁移把整个用户目录种成工作区清单第一行、读写执行全开；
    // 夹具的 config 带着 configSchema:12，跳过了那一步，这里照真首跑的样子种上。onboarding 也拿掉（夹具默认记着「向导已走完」）：
    // 真首跑没有这条记录，而「拿掉首跑那一行」只在头一回走向导时才做（util.js untouchedHomeWorkspace ①）。
    fx = await startBrowserFixture({ ok, prefix: 'ruyi-onboard-ws-', config: { newLook: false, defaultWorkspace: undefined, onboarding: undefined },
      beforeServe({ home }) {
        const file = path.join(home, 'config.json');
        const cfg = JSON.parse(fs.readFileSync(file, 'utf8'));
        cfg.workspaces = [{ path: home, read: true, write: true, execute: true }];
        fs.writeFileSync(file, JSON.stringify(cfg), 'utf8');
      } });
    const wsKey = p => String(p || '').replace(/[\\/]+/g, '/').replace(/\/+$/, '').toLowerCase();
    const target = path.join(fx.root, 'my-folder');
    fs.mkdirSync(target, { recursive: true });

    await fx.evaluate(`(document.getElementById('reopenOnboardingBtn').click(), true)`);
    ok(Boolean(await fx.waitForEval(`document.querySelector('.onboard-wiz-next') ? 1 : null`, 200)), 'W0 向导打开了');
    // W5：先往前走一步（到「引擎」），此刻后面的步骤一格都不许是绿的。
    await fx.evaluate(`(document.querySelector('.onboard-wiz-next').click(), true)`);
    await sleep(250);
    const rail = await fx.evaluate(`(() => {
      const items = [...document.querySelectorAll('.onboard-wiz-rail-item')];
      const cur = items.findIndex(n => n.classList.contains('current'));
      return { cur, doneAhead: items.filter((n, i) => i >= cur && n.classList.contains('done')).map(n => n.textContent),
        skip: (document.querySelector('.onboard-wiz-skip') || {}).textContent || '' };
    })()`);
    ok(rail && rail.cur === 1 && rail.doneAhead.length === 0, `W5 走到第二步时，当前与后面的步骤不预先画成「已完成」（实测 ${JSON.stringify(rail)}）`);
    ok(rail && rail.skip === '退出引导', `W6a 整个向导的退出叫「退出引导」（实测 ${JSON.stringify(rail && rail.skip)}）`);
    // W8（走查 U11）：选「本机的模型服务」→ 下一步的步骤计数行不写「填入 API Key」（本机服务不要密钥）。
    await fx.evaluate(`(document.querySelectorAll('.onboard-wiz-engine .onboard-wiz-card')[1].click(), true)`);
    await sleep(150);
    await fx.evaluate(`(document.querySelector('.onboard-wiz-next').click(), true)`);
    const counter = await fx.waitForEval(`(() => { const c = document.querySelector('.onboard-wiz-counter'); return c && /3/.test(c.textContent) ? c.textContent : null; })()`, 200);
    ok(Boolean(counter) && !/API Key/i.test(counter) && /本机/.test(counter), `W8 本机服务那一支，步骤计数行不写「填入 API Key」（实测 ${JSON.stringify(counter)}）`);
    for (let i = 0; i < 8; i++) {
      const at = await fx.evaluate(`Boolean(document.querySelector('.onboard-wiz-workspace'))`);
      if (at) break;
      // 服务商那一步没有「下一步」，前进键是「先跳过」。
      await fx.evaluate(`((document.querySelector('.onboard-wiz-next') || document.querySelector('.onboard-wiz-skipstep')).click(), true)`);
      await sleep(250);
    }
    const step = await fx.waitForEval(`(() => {
      const w = document.querySelector('.onboard-wiz-workspace');
      if (!w) return null;
      const input = w.querySelector('.onboard-wiz-path-input');
      return { input: Boolean(input), label: input ? input.getAttribute('aria-label') : '', use: Boolean(w.querySelector('.onboard-wiz-path-use')) };
    })()`, 200);
    ok(Boolean(step) && step.input && step.use && Boolean(step.label), `W1 这一步常驻一个手填框和「用这个文件夹」（实测 ${JSON.stringify(step)}）`);

    const warn = await fx.evaluate(`(() => {
      const w = document.querySelector('.onboard-wiz-workspace .onboard-wiz-warn');
      return w ? { text: w.textContent, btn: Boolean(w.querySelector('.onboard-wiz-dedicated')), dw: window.state.config.defaultWorkspace, home: window.state.status && window.state.status.homeDir } : null;
    })()`);
    ok(Boolean(warn) && warn.btn && /整个用户目录/.test(warn.text), `W4 工作文件夹＝整个用户目录：醒目提示并给「用一个专用文件夹」（实测 ${JSON.stringify(warn)}）`);
    await fx.evaluate(`(document.querySelector('.onboard-wiz-workspace .onboard-wiz-dedicated').click(), true)`);
    const dedicated = await fx.waitForEval(`(() => {
      const dw = String(window.state.config.defaultWorkspace || '');
      return /如意工作区$/.test(dw) && !document.querySelector('.onboard-wiz-workspace .onboard-wiz-warn') ? dw : null;
    })()`, 300);
    ok(Boolean(dedicated) && fs.existsSync(dedicated), `W4b 点它：建出「如意工作区」、设成默认、提示消失（实测 ${dedicated}）`);
    const afterDedicated = await fx.waitForEval(`(() => {
      const s = document.querySelector('.onboard-wiz-status');
      const text = s ? s.textContent : '';
      return /整个用户目录/.test(text) ? { text, ws: (window.state.config.workspaces || []).map(w => ({ ...w })), home: window.state.status.homeDir } : null;
    })()`, 300) || await fx.evaluate(`({ text: (document.querySelector('.onboard-wiz-status') || {}).textContent || '', ws: window.state.config.workspaces, home: window.state.status.homeDir })`);
    const wsNow = (afterDedicated && afterDedicated.ws) || [];
    ok(wsKey(afterDedicated && afterDedicated.home) === wsKey(fx.home) && wsNow.length === 1 && wsKey(wsNow[0].path) === wsKey(dedicated)
      && !wsNow.some(w => wsKey(w.path) === wsKey(fx.home)),
      `W4d 换成专用文件夹：首跑默认的「整个用户目录」那一行从工作区清单里拿掉了（实测 ${JSON.stringify(wsNow)}）`);
    ok(Boolean(afterDedicated) && /工作区权限/.test(afterDedicated.text) && wsKey(afterDedicated.text).includes(wsKey(fx.home)),
      `W4d-2 状态行说清拿掉了哪一行、在哪能加回来（实测 ${JSON.stringify(afterDedicated && afterDedicated.text)}）`);
    let diskWs = [];
    for (let i = 0; i < 50; i++) {
      try { diskWs = JSON.parse(fs.readFileSync(path.join(fx.home, 'config.json'), 'utf8')).workspaces || []; } catch { diskWs = []; }
      if (diskWs.length === 1) break;
      await sleep(100);
    }
    ok(diskWs.length === 1 && wsKey(diskWs[0].path) === wsKey(dedicated), `W4d-3 落盘：config.json 的 workspaces 里只剩专用文件夹（实测 ${JSON.stringify(diskWs)}）`);
    const again = await fx.request('POST', '/api/workspace/dedicated', {});
    ok(again && again.json && again.json.ok === true && again.json.path === dedicated, `W4c POST /api/workspace/dedicated 再调一次：复用同一个文件夹（实测 ${JSON.stringify(again && again.json)}）`);

    if (process.platform !== 'win32') {
      await fx.evaluate(`(document.querySelector('.onboard-wiz-workspace .onboard-wiz-pick').click(), true)`);
      const err = await fx.waitForEval(`(() => {
        const e = document.querySelector('.onboard-wiz-workspace .onboard-wiz-error');
        return e ? { text: e.textContent, role: e.getAttribute('role'), focus: document.activeElement && document.activeElement.classList.contains('onboard-wiz-path-input') } : null;
      })()`, 200);
      ok(Boolean(err) && err.role === 'alert' && /Windows/.test(err.text) && /粘贴/.test(err.text) && !/object Object/.test(err.text),
        `W2 选择器打不开：向导里就地说清原因（role=alert，服务端那句人话、不是「[object Object]」；实测 ${JSON.stringify(err)}）`);
      ok(Boolean(err) && err.focus, 'W2b 焦点落到手填框上');
    }

    await fx.evaluate(`(() => {
      const input = document.querySelector('.onboard-wiz-workspace .onboard-wiz-path-input');
      input.value = ${JSON.stringify('"' + target + '"')};
      input.dispatchEvent(new Event('input', { bubbles: true }));
      document.querySelector('.onboard-wiz-workspace .onboard-wiz-path-use').click();
      return true;
    })()`);
    // 比「文件夹名」而不是整条路径：Windows 上服务端会把 8.3 短名（RUNNER~1）等归一化，整条逐字比会假红。
    const done = await fx.waitForEval(`(() => {
      const w = document.querySelector('.onboard-wiz-workspace');
      if (!w || !/[\\\\/]my-folder$/.test(String(window.state.config.defaultWorkspace || ''))) return null;
      const r = { current: w.textContent.includes('my-folder'), error: Boolean(w.querySelector('.onboard-wiz-error')) };
      return r.current && !r.error ? r : null;   // state 先变、保存回包后才重画：等屏幕上那一版
    })()`, 300) || await fx.evaluate(`(() => { const w = document.querySelector('.onboard-wiz-workspace'); return w ? { current: w.textContent.includes('my-folder'), error: Boolean(w.querySelector('.onboard-wiz-error')), dw: window.state.config.defaultWorkspace } : null; })()`);
    ok(Boolean(done) && done.current && !done.error, `W3 粘贴带引号的完整路径 → 成为默认工作文件夹、原因那句消失（实测 ${JSON.stringify(done)}）`);
    let saved = '';
    for (let i = 0; i < 50 && saved !== target; i++) {
      try { saved = JSON.parse(fs.readFileSync(path.join(fx.home, 'config.json'), 'utf8')).defaultWorkspace || ''; } catch { saved = ''; }
      if (saved !== target) await sleep(100);
    }
    ok(saved === target, `W3b 落盘：config.json 的 defaultWorkspace 就是它（实测 ${saved}）`);
    const wsAfterPaste = (await fx.evaluate(`(window.state.config.workspaces || []).map(w => w.path)`)) || [];
    ok(wsAfterPaste.length === 2 && wsKey(wsAfterPaste[0]) === wsKey(target) && wsKey(wsAfterPaste[1]) === wsKey(dedicated),
      `W4e 再换一个文件夹：用户自己选过的「如意工作区」那一行原样留着，只是排到第二（实测 ${JSON.stringify(wsAfterPaste)}）`);
    // W6：走到最后一步，那里不再给「退出引导」。
    for (let i = 0; i < 6; i++) {
      if (await fx.evaluate(`Boolean(document.querySelector('.onboard-wiz-finish'))`)) break;
      await fx.evaluate(`((document.querySelector('.onboard-wiz-next') || document.querySelector('.onboard-wiz-skipstep')).click(), true)`);
      await sleep(250);
    }
    const last = await fx.evaluate(`({ finish: Boolean(document.querySelector('.onboard-wiz-finish')), skip: Boolean(document.querySelector('.onboard-wiz-skip')) })`);
    ok(last.finish && !last.skip, `W6 最后一步只有「完成」，没有「退出引导」（实测 ${JSON.stringify(last)}）`);
    // W7（走查 U1）：向导里选文件夹不为它凭空建一条空线程 —— 修前新用户一进来就有一条「排队」的空线程，管家还说「你回来了」。
    const listed = await fx.request('GET', '/api/sessions');
    const rows = Array.isArray(listed && listed.json) ? listed.json : ((listed && listed.json && (listed.json.sessions || listed.json.items)) || []);
    const threads = rows.filter(r => r && String(r.id || '') !== 'steward');
    ok(threads.length === 0, `W7 走完文件夹这一步，一条线程都没有被建出来（实测 ${threads.length} 条：${JSON.stringify(threads.map(r => r.title))}）`);

    // W9（走查 P1）：设置页「工作区权限」清单的长路径从中间省略。同一个很长的父目录下放两个工作区 —— 修前从尾部截断，
    // 两行看起来一字不差；现在开头（盘符）与最后一级文件夹名都在，前段被省略号吃掉。textContent／title 仍是完整路径。
    await fx.evaluate(`(() => { const bd = document.querySelector('.onboard-wizard-backdrop'); if (bd && bd.__close) bd.__close(); return true; })()`);
    const longParent = path.join(fx.root, 'a-really-long-parent-folder-name-for-truncation-'.repeat(2) + 'end');
    const alpha = path.join(longParent, 'project-alpha');
    const beta = path.join(longParent, 'project-beta');
    for (const dir of [alpha, beta]) fs.mkdirSync(dir, { recursive: true });
    await fx.evaluate(`(() => { document.getElementById('openSettingsBtn').click(); return true; })()`);
    await fx.waitForEval(`(() => !document.getElementById('settingsModal').classList.contains('hidden') ? 1 : null)()`, 200);
    for (const dir of [alpha, beta]) {
      await fx.evaluate(`(() => {
        const input = document.getElementById('workspaceAddInput');
        input.value = ${JSON.stringify(dir)};
        input.dispatchEvent(new Event('input', { bubbles: true }));
        document.getElementById('workspaceAddBtn').click();
        return true;
      })()`);
      await fx.waitForEval(`(window.state.config.workspaces || []).some(w => String(w.path).toLowerCase() === ${JSON.stringify(dir.toLowerCase())}) && !document.getElementById('workspaceAddBtn').disabled ? 1 : null`, 200);
    }
    // 设置页「基础」页签里才量得到尺寸（隐藏页签宽度为 0）。
    await fx.evaluate(`(() => { document.querySelectorAll('#settingsTabs .settings-nav-group').forEach(g => g.classList.add('is-open')); const b = document.querySelector('#settingsTabs button[data-stab="basic"]'); if (b) b.click(); return true; })()`);
    const permRows = await fx.waitForEval(`(() => {
      const nodes = [...document.querySelectorAll('#workspacePermList .ws-perm-path')];
      const out = nodes.map(n => {
        const head = n.querySelector('.path-mid-head'), tail = n.querySelector('.path-mid-tail');
        const box = n.getBoundingClientRect(), tb = tail ? tail.getBoundingClientRect() : null;
        return { mid: n.classList.contains('path-mid'), text: n.textContent, title: n.title, tail: tail ? tail.textContent : '',
          width: box.width, headCut: Boolean(head) && head.scrollWidth > head.clientWidth + 1,
          tailWhole: Boolean(tail) && tail.scrollWidth <= tail.clientWidth + 1, tailInside: Boolean(tb) && tb.right <= box.right + 1 && tb.width > 0 };
      });
      return out.length >= 4 && out.every(r => r.width > 0) ? out : null;
    })()`, 300);
    const rowFor = dir => (permRows || []).find(r => wsKey(r.text) === wsKey(dir));
    for (const [dir, name] of [[alpha, 'project-alpha'], [beta, 'project-beta']]) {
      const r = rowFor(dir);
      ok(Boolean(r) && r.mid && r.text === r.title && wsKey(r.title) === wsKey(dir) && /[\\/]project-(alpha|beta)$/.test(r.tail) && r.tail.endsWith(name),
        `W9a ${name}：清单行是「中间省略」的两段，textContent／title 仍是完整路径，后段就是最后一级文件夹名（实测 ${JSON.stringify(r)}）`);
      ok(Boolean(r) && r.headCut && r.tailWhole && r.tailInside,
        `W9b ${name}：放不下时省略的是前段，最后一级文件夹名完整可见（实测 ${JSON.stringify(r && { headCut: r.headCut, tailWhole: r.tailWhole, tailInside: r.tailInside, width: r.width })}）`);
    }

    // W10（审查发现）：向导走过一遍之后，用户照 W4d 那句提示去设置页「默认工作文件夹」把整个用户目录加回来、设回默认 ——
    // 这条写口不写 recentWorkspaces、不留备注，那一行与首跑自动带进来的那一行一模一样。再从向导「选一个工作文件夹」那一步
    // 点「用一个专用文件夹」：这一行是用户亲手加回来的，必须原样留着（修前判据只看那一行本身，又把它删了）。
    const wsSnapshot = () => fx.evaluate(`({ dw: window.state.config.defaultWorkspace, ws: (window.state.config.workspaces || []).map(w => ({ ...w })), saving: Boolean(document.getElementById('workspaceInput') && document.getElementById('workspaceInput').disabled) })`);
    await fx.evaluate(`(() => { const i = document.getElementById('workspaceInput'); i.value = ${JSON.stringify(fx.home)}; i.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
    let readded = null;
    for (let i = 0; i < 50; i++) {
      readded = await wsSnapshot();
      if (readded && !readded.saving && wsKey(readded.dw) === wsKey(fx.home) && readded.ws[0] && wsKey(readded.ws[0].path) === wsKey(fx.home)) break;
      await sleep(100);
    }
    ok(Boolean(readded) && wsKey(readded.dw) === wsKey(fx.home) && readded.ws.length === 5 && wsKey(readded.ws[0].path) === wsKey(fx.home)
      && readded.ws[0].read !== false && readded.ws[0].write !== false && readded.ws[0].execute !== false && !readded.ws[0].note,
      `W10-0 设置页把整个用户目录加回来、设回默认：排第一、读写执行全开、没备注（实测 ${JSON.stringify(readded)}）`);
    await fx.evaluate(`(() => { document.querySelectorAll('#settingsModal [data-close-modal]').forEach(b => b.click()); return true; })()`);
    await fx.evaluate(`import('/js/onboarding-wizard.js').then(m => { m.openSharedOnboarding({ startStep: 'workspace' }); return true; })`);
    const reopened = await fx.waitForEval(`document.querySelector('.onboard-wiz-workspace .onboard-wiz-dedicated') ? 1 : null`, 300);
    ok(Boolean(reopened), 'W10-1 重开向导落在文件夹那一步，默认又是整个用户目录 → 照旧给「用一个专用文件夹」');
    await fx.evaluate(`(document.querySelector('.onboard-wiz-workspace .onboard-wiz-dedicated').click(), true)`);
    let kept = null;
    for (let i = 0; i < 50; i++) {
      kept = await fx.evaluate(`({ dw: window.state.config.defaultWorkspace, ws: (window.state.config.workspaces || []).map(w => w.path),
        status: (document.querySelector('.onboard-wiz-status') || {}).textContent || '', warn: Boolean(document.querySelector('.onboard-wiz-workspace .onboard-wiz-warn')) })`);
      if (kept && wsKey(kept.dw) === wsKey(dedicated) && !kept.warn) break;
      await sleep(100);
    }
    ok(Boolean(kept) && wsKey(kept.dw) === wsKey(dedicated) && kept.ws.length === 5 && wsKey(kept.ws[0]) === wsKey(dedicated)
      && kept.ws.some(p => wsKey(p) === wsKey(fx.home)),
      `W10 用户亲手加回来的整个用户目录：换专用文件夹时原样留着，只是让出第一（实测 ${JSON.stringify(kept)}）`);
    ok(Boolean(kept) && !/工作区权限/.test(kept.status), `W10b 没拿掉任何一行，状态行也不说「已拿掉」（实测 ${JSON.stringify(kept && kept.status)}）`);
    let diskKept = [];
    for (let i = 0; i < 30; i++) {
      try { diskKept = JSON.parse(fs.readFileSync(path.join(fx.home, 'config.json'), 'utf8')).workspaces || []; } catch { diskKept = []; }
      if (diskKept[0] && wsKey(diskKept[0].path) === wsKey(dedicated)) break;
      await sleep(100);
    }
    ok(diskKept.length === 5 && diskKept.some(w => wsKey(w.path) === wsKey(fx.home)), `W10c 落盘：整个用户目录那一行还在（实测 ${JSON.stringify(diskKept.map(w => w.path))}）`);
    await fx.evaluate(`(() => { const bd = document.querySelector('.onboard-wizard-backdrop'); if (bd && bd.__close) bd.__close(); return true; })()`);

    // W11（第二轮审查发现）：从更早的版本升上来的老用户 —— 没有向导记录、从没用选择器挑过文件夹（recentWorkspaces 空），
    // 家目录那一行是 to:10 迁移种的、读写执行全开、没备注，在配置里与首跑那一行一模一样；可他一直在里面开线程。删了服务商后
    // 从管家「接一个模型」卡重开向导、点「用一个专用文件夹」：这一行他一直在用，原样留着（有线程就不是首跑，与 isFirstRun 同判据）。
    // （__close 只摘弹层、不写「以后再说」的记录 —— 那是 __cancel／Esc 的事 —— 所以这里没有在飞的写盘会把下面摆好的配置盖回去。）
    const oldThread = await fx.request('POST', '/api/sessions', { title: '老用户的线程', cwd: fx.home });
    const oldCfg = await fx.request('POST', '/api/config', { onboarding: null, recentWorkspaces: [], workspaces: [{ path: fx.home, read: true, write: true, execute: true }] });
    const oldList = await fx.request('GET', '/api/sessions');
    const oldSessions = (oldList && oldList.json && oldList.json.sessions) || [];
    const oldConfig = oldCfg && oldCfg.json && oldCfg.json.config;
    ok(Boolean(oldThread && oldThread.json && oldThread.json.ok) && oldSessions.length >= 1 && Boolean(oldConfig) && oldConfig.onboarding === null
      && Array.isArray(oldConfig.recentWorkspaces) && oldConfig.recentWorkspaces.length === 0
      && oldConfig.workspaces.length === 1 && wsKey(oldConfig.workspaces[0].path) === wsKey(fx.home) && wsKey(oldConfig.defaultWorkspace) === wsKey(fx.home),
      `W11-0 摆成老用户：没有向导记录、最近用过为空、清单只有整个用户目录、已有 ${oldSessions.length} 条线程（实测 ${JSON.stringify(oldConfig && { onboarding: oldConfig.onboarding, recent: oldConfig.recentWorkspaces, ws: oldConfig.workspaces })}）`);
    await fx.evaluate(`(() => { window.state.config = ${JSON.stringify(oldConfig)}; window.state.sessions = ${JSON.stringify(oldSessions)}; return true; })()`);
    await fx.evaluate(`import('/js/onboarding-wizard.js').then(m => { m.openSharedOnboarding({ startStep: 'workspace' }); return true; })`);
    ok(Boolean(await fx.waitForEval(`document.querySelector('.onboard-wiz-workspace .onboard-wiz-dedicated') ? 1 : null`, 300)),
      'W11-1 老用户重开向导落在文件夹那一步，默认是整个用户目录 → 照旧给「用一个专用文件夹」');
    await fx.evaluate(`(document.querySelector('.onboard-wiz-workspace .onboard-wiz-dedicated').click(), true)`);
    let veteran = null;
    for (let i = 0; i < 50; i++) {
      veteran = await fx.evaluate(`({ dw: window.state.config.defaultWorkspace, ws: (window.state.config.workspaces || []).map(w => w.path),
        status: (document.querySelector('.onboard-wiz-status') || {}).textContent || '', warn: Boolean(document.querySelector('.onboard-wiz-workspace .onboard-wiz-warn')) })`);
      if (veteran && wsKey(veteran.dw) === wsKey(dedicated) && !veteran.warn) break;
      await sleep(100);
    }
    ok(Boolean(veteran) && wsKey(veteran.dw) === wsKey(dedicated) && veteran.ws.length === 2 && wsKey(veteran.ws[0]) === wsKey(dedicated)
      && wsKey(veteran.ws[1]) === wsKey(fx.home) && !/工作区权限/.test(veteran.status),
      `W11 已经有线程的老用户：换专用文件夹时整个用户目录那一行原样留着（只让出第一），状态行不说「已拿掉」（实测 ${JSON.stringify(veteran)}）`);
    await fx.evaluate(`(() => { const bd = document.querySelector('.onboard-wizard-backdrop'); if (bd && bd.__close) bd.__close(); return true; })()`);
    ok(fx.exceptions.length === 0, `F1 零未捕获异常（${JSON.stringify(fx.exceptions)}）`);
  } catch (error) {
    fail++;
    console.log('FAIL fatal: ' + (error && error.stack || error));
  } finally {
    if (fx) await fx.close({ keepRoot: fail > 0 });
  }
  console.log('\nONBOARDING WORKSPACE BROWSER E2E: ' + (fail ? `FAIL (${fail})` : 'ALL PASS'));
  process.exit(fail ? 1 : 0);
})();
