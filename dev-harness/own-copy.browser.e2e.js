#!/usr/bin/env node
'use strict';
require('./lib/self-isolate-home.js'); // 直跑时家目录自隔离(见 lib 头注)
// An own copy of the Git folder, chosen before anything is sent (public/js/own-copy.js; the server half unit/thread-own-copy.test.js).
// Real browser, real git. Another thread is at work in the same repository: the line says who, one button makes the copy after the
// question about uncommitted files, the words in the box stay, and the sentence then runs in the copy. Both languages, 1280 and 375.
// RUYI_SHOTS=<folder> keeps pictures of the line. 判定行:`OWN COPY BROWSER E2E: ALL PASS`。
const fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const { createRunner } = require('./lib/harness');
const { startTwoViews } = require('./lib/two-views-page');
const runner = createRunner('OWN COPY BROWSER');
const { ok } = runner;
const q = JSON.stringify;
const git = (dir, ...args) => execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { windowsHide: true, encoding: 'utf8', stdio: 'pipe' }).trim();

(async () => {
  let p = null;
  try {
    let repo;
    p = await startTwoViews({ ok, prefix: 'ruyi-own-copy-', config: { newLook: false, permissionMode: 'auto' },
      beforeServe(f, saved) {
        repo = path.join(f.root, 'folder-0');
        git(repo, 'init', '-q'); fs.writeFileSync(path.join(repo, 'plan.md'), 'committed'); git(repo, 'add', '.'); git(repo, 'commit', '-qm', 'a');
        fs.writeFileSync(path.join(repo, 'plan.md'), 'not committed');
        saved.stewardWorkspaceRoot = path.join(f.root, 'copies');
      } });
    const { fx, a, b, held, at, ev, until, eventually, read, bench, type, send, sleep, channel } = p;
    // The second thread works in the same repository.
    await fx.request('PATCH', '/api/sessions/' + b.id, { cwd: repo });
    const line = () => ev(`(() => { const host = document.getElementById('ownCopyLine'), box = host.getBoundingClientRect(); return { shown: !host.classList.contains('hidden') && box.height > 0, text: host.querySelector('.resume-banner-text')?.textContent || '',
      buttons: [...host.querySelectorAll('button')].map(n => n.textContent), fits: box.left >= 0 && box.right <= innerWidth + 1 && host.scrollWidth <= host.clientWidth + 1 && [...host.children].every(n => n.getBoundingClientRect().right <= box.right + 1) }; })()`);
    const sees = test => eventually(async () => { const now = await line(); return test(now) ? now : null; }, 120);
    const press = label => ev(`[...document.querySelectorAll('#ownCopyLine button')].find(n => n.textContent === ${q(label)}).click(), true`);
    const shot = async name => {
      if (!process.env.RUYI_SHOTS) return;
      const image = await fx.cdp.send('Page.captureScreenshot', { format: 'png' });
      fs.mkdirSync(process.env.RUYI_SHOTS, { recursive: true }); fs.writeFileSync(path.join(process.env.RUYI_SHOTS, name + '.png'), Buffer.from(image.data, 'base64'));
    };
    const size = async (width, height) => { await fx.cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false }); await sleep(500); };
    const bothSizes = async name => { for (const [width, height] of [[1280, 800], [375, 760]]) { await size(width, height); const now = await line(); ok(now.shown && now.fits, `${name} ${width}: the line fits (got ${q(now)})`); await shot(name + '-' + width); } await size(1280, 800); };

    for (const locale of ['zh-CN', 'en-US']) {
      const words = await ev(`fetch('/locales/${locale}.json').then(r => r.json())`), say = key => words[key];
      await fx.request('POST', '/api/config', { locale }); await p.reload(); await bench(a);
      ok(!(await line()).shown, `${locale}: nobody else at work, no line`);
      const word = '慢-' + locale.slice(0, 2);
      await p.elsewhere(b, word); await eventually(() => held.has(word));
      let now = await sees(n => n.shown);
      ok(now && now.text.includes(b.title) && q(now.buttons) === q([say('ownCopy.make')]), `${locale}: who is at work and one button (got ${q(now)})`);
      ok(!now.text.includes('{{') && !now.text.includes('ownCopy.'), `${locale}: in words`);
      await bothSizes(locale + '-offer');
      if (locale === 'zh-CN') {
        await type(at.bench, '写一张表'); await press(say('ownCopy.make'));
        now = await sees(n => n.buttons.length === 2);
        ok(now && q(now.buttons) === q([say('folderWait.openAnyway'), say('ownCopy.stay')]) && /1/.test(now.text), `the files without a commit are asked about first (got ${q(now)})`);
        await bothSizes(locale + '-ask');
        // The request is held on the page, so Send comes while the copy is made.
        await ev(`(() => { const real = window.fetch; window.fetch = async (url, options) => { if (String(url).includes('/arbiter/elsewhere') && !String(options?.body).includes('"look"')) { window.fetch = real; await new Promise(go => { window.__copyGo = go; }); } return real(url, options); }; return true; })()`);
        await press(say('folderWait.openAnyway'));
        await eventually(() => ev('Boolean(window.__copyGo)'));
        ok(Boolean(await sees(n => n.text === say('ownCopy.making'))), 'the line says that the copy is being made');
        await send(at.bench); await sleep(800);
        ok((await p.holds(at.bench, '写一张表'))[0] && (await p.toasts()).includes(say('ownCopy.willSend')), 'Send waits, the words stay in the box, and the page says so');
        ok(!(await read(a.id)).session.messages.some(m => m.content === '写一张表'), 'nothing was sent in the shared folder');
        await shot(locale + '-making');
        await ev('window.__copyGo(), true');
        now = await sees(n => n.text.includes('ruyi/'));
        const id = now ? await ev('window.state.currentSession.id') : a.id;
        await channel(id, 'turn');
        const thread = (await read(id)).session;
        ok(now && thread.id !== a.id && thread.cwd.startsWith(path.join(fx.root, 'copies')) && now.text.includes(thread.cwd), `a thread that had been talking goes on in a new one, and the line says where (got ${q([now, thread.cwd])})`);
        ok(thread.messages.filter(m => m.role === 'user' && m.content === '写一张表').length === 1 && !(await read(a.id)).session.messages.some(m => m.content === '写一张表'), 'the sentence ran once, in the copy');
        ok((await p.holds(at.bench, ''))[0], 'the box is empty after it');
        ok(thread.cwd.startsWith(path.join(fx.root, 'copies')) && git(repo, 'log', '--format=%s') === 'a', 'still in the copy, nothing merged back');
        await shot(locale + '-toast'); await sleep(6000);
        await bothSizes(locale + '-place');
      }
      held.get(word)(); await channel(b.id, 'turn');
      await bench(a); ok(Boolean(await sees(n => !n.shown)), `${locale}: the other one is done, the line is gone`);
      if (locale === 'en-US') {
        // The thread that works in the copy says so, in this language too.
        await ev(`window.state.sessions.find(s => s.id !== ${q(a.id)} && s.id !== ${q(b.id)}) && document.querySelector('#railList [data-session-id="' + window.state.sessions.find(s => s.id !== ${q(a.id)} && s.id !== ${q(b.id)}).id + '"] .steward-board-thread-title').click(), true`);
        now = await sees(n => n.text.includes('ruyi/'));
        ok(now && !now.text.includes('{{'), `en-US: the place of the copy (got ${q(now)})`);
        await bothSizes(locale + '-place');
        // No branch checked out there (a rebase, a single commit): the folder alone.
        const open = await ev('window.state.currentSession.id'), folder = (await read(open)).session.cwd;
        git(folder, 'checkout', '-q', '--detach');
        await p.reload(); await ev(`document.querySelector('#railList [data-session-id="${open}"] .steward-board-thread-title').click(), true`);
        now = await sees(n => n.text.includes(folder));
        ok(now && now.text === say('ownCopy.placeNoBranch').replace('{{folder}}', folder), `en-US: the folder alone when no branch is checked out (got ${q(now)})`);
        await bothSizes(locale + '-detached');
      }
    }
    ok(p.fx.exceptions.length === 0, `no page errors (got ${q(p.fx.exceptions).slice(0, 400)})`);
  } catch (error) { ok(false, 'fixture failure: ' + (error && error.stack || error)); }
  finally { if (p) await p.close(); }
  runner.done({ exit: true });
})();
