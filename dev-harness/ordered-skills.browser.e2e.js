#!/usr/bin/env node
'use strict';
require('./lib/self-isolate-home.js');
const fs = require('node:fs');
const path = require('node:path');
const { createRunner } = require('./lib/harness');
const { startBrowserFixture, sleep } = require('./lib/browser-fixture');
const t = createRunner('ON-DEMAND SKILLS BROWSER');
const { ok } = t;

(async () => {
  let fx, count = 0, release, received = false;
  const hold = new Promise(resolve => { release = resolve; });
  const ids = ['ordered-a', 'ordered-b'];
  try {
    fx = await startBrowserFixture({
      ok, prefix: 'ruyi-skill-read-', workbenchRoot: process.env.RUYI_SKILL_TEST_ROOT,
      config: { newLook: false, uiMode: 'pro', permissionMode: 'acceptEdits', toolLoadingMode: 'full', stewardEnabledV1: false },
      prepare: async f => {
        for (const id of ids) {
          const dir = path.join(f.home, 'skills', id);
          fs.mkdirSync(dir, { recursive: true });
          const guide = id === ids[0] ? 'Long guide. '.repeat(2500) : 'Use helper.md when needed.';
          fs.writeFileSync(path.join(dir, 'helper.md'), 'HELPER_' + id);
          fs.writeFileSync(path.join(dir, 'SKILL.md'), '---\nname: ' + id + '\ndescription: demo\n---\n\n' + guide);
        }
        const r = await f.request('POST', '/api/sessions', { title: 'Skills', cwd: f.work });
        f.sid = r.json.session.id;
        const saved = await f.request('POST', '/api/session/skills', { sessionId: f.sid, skills: ids });
        ok(saved.json.skills.length === 2, 'two selected skills saved');
      },
      provider: async ctx => {
        if (!ctx.body.tools?.some(item => item.function.name === 'skill_read')) { ctx.text('idle'); ctx.stop(); return; }
        if (count++ === 0) {
          const prompt = JSON.stringify(ctx.messages);
          ok(prompt.includes('[ordered-a] PARTIAL') && prompt.includes('Use helper.md'), 'long excerpt and short guide both injected');
          ok(!ctx.body.tools.some(t => t.function.name === 'skill_step') && !prompt.includes('ONE AT A TIME'), 'no step protocol');
          const calls = [
            ['skill_read', { id: ids[1], file: 'helper.md', offset: 2 }],
            ['skill_read', { id: ids[1], file: 'helper.md', offset: 0 }],
            ['skill_read', { id: ids[0], filesOnly: true }],
            ['file_write', { path: path.join(fx.work, 'result.txt'), content: 'WORK_DONE' }],
          ];
          const tool_calls = calls.map(([name, args], index) => ({
            index, id: 'call_' + index, type: 'function', function: { name, arguments: JSON.stringify(args) },
          }));
          ctx.sse({ choices: [{ index: 0, delta: { role: 'assistant', tool_calls }, finish_reason: null }] });
          ctx.sse({ choices: [{ index: 0, delta: {}, finish_reason: 'tool_calls' }] });
          return;
        }
        const results = ctx.messages.filter(m => m.role === 'tool').map(m => m.content);
        ok(results.length === 4 && results[0].includes('offset') && results[1].includes('HELPER_ordered-b') && results[2].includes('helper.md')
          && !results[2].includes('Long guide.'), 'one batch reads the second resource first and only lists the first directory');
        received = true;
        await Promise.race([hold, sleep(12000)]);
        ctx.text('SKILLS_DONE'); ctx.stop();
      },
    });
    const reload = async () => {
      await fx.evaluate("localStorage.setItem('wcw.shellMode','classic'); localStorage.setItem('wcw.lastSession','" + fx.sid + "'); location.reload(); true");
      await sleep(600);
      return fx.waitForEval("window.state?.currentSession?.id === '" + fx.sid + "'", 200);
    };
    ok(await reload(), 'selected session opened');
    await fx.evaluate("(() => { const input = document.querySelector('#promptInput'); input.value = 'Apply selected skills'; input.dispatchEvent(new Event('input', { bubbles: true })); document.querySelector('#sendBtn').click(); return true; })()");
    for (let i = 0; !received && i < 200; i++) await sleep(50);
    ok(received && await fx.evaluate("!document.querySelector('.skill-progress')"), 'no live checklist');
    release();
    ok(await fx.waitForEval("document.body.textContent.includes('SKILLS_DONE') && window.state.currentSession?.messages?.at(-1)?.role === 'assistant'", 200), 'assistant reply received');
    ok(await fx.evaluate("!window.state.currentSession.messages.at(-1).skillProgress"), 'no progress persisted');
    await reload();
    ok(await fx.waitForEval("document.body.textContent.includes('SKILLS_DONE') && !document.querySelector('.skill-progress')", 150), 'clean history after reload');
    ok(count === 2, 'one tool batch and one answer');
    ok(fs.readFileSync(path.join(fx.work, 'result.txt'), 'utf8') === 'WORK_DONE', 'write succeeds without reading the long guide');
    ok(!fx.exceptions.length && !fx.consoleErrors.length, 'clean browser ' + fx.exceptions.slice(0, 2).join(' '));
  } catch (error) { t.fail(error.stack || String(error)); }
  finally { release(); if (fx) await fx.close(); }
  t.done({ exit: true });
})();
