#!/usr/bin/env node
'use strict';
require('./lib/self-isolate-home.js');
const fs = require('node:fs');
const path = require('node:path');
const { createRunner } = require('./lib/harness');
const { startBrowserFixture, sleep } = require('./lib/browser-fixture');
const t = createRunner('ORDERED SKILLS BROWSER');
const { ok } = t;

(async () => {
  let fx, count = 0, release;
  const hold = new Promise(resolve => { release = resolve; });
  const ids = ['ordered-a', 'ordered-b'];
  try {
    fx = await startBrowserFixture({
      ok, prefix: 'ruyi-skill-order-', config: { uiMode: 'pro' },
      prepare: async f => {
        for (const id of ids) {
          const dir = path.join(f.home, 'skills', id);
          fs.mkdirSync(dir, { recursive: true });
          fs.writeFileSync(path.join(dir, 'SKILL.md'), '---\nname: ' + id + '\ndescription: demo\n---\n\nApply this guide.');
        }
        const r = await f.request('POST', '/api/sessions', { title: 'Ordered', cwd: f.work });
        f.sid = r.json.session.id;
        const saved = await f.request('POST', '/api/session/skills', { sessionId: f.sid, skills: ids });
        ok(saved.json.skills.length === 2, 'two selected skills saved');
      },
      provider: async ctx => {
        if (!ctx.body.tools?.some(item => item.function.name === 'skill_step')) { ctx.text('idle'); ctx.stop(); return; }
        const index = count++;
        if (index === 0) return ctx.toolCall('skill_read', { id: ids[1] }, 'bad_order');
        if (index === 1) {
          ok(ctx.messages.some(m => m.role === 'tool' && m.content.includes('Only read the current')), 'out-of-order read rejected');
          return ctx.toolCall('skill_read', { id: ids[0] }, 'read_first');
        }
        if (index === 2) return ctx.toolCall('skill_step', { id: ids[0], status: 'completed' }, 'done_first');
        if (index === 3) {
          await Promise.race([hold, sleep(12000)]);
          return ctx.toolCall('skill_step', { id: ids[1], status: 'skipped' }, 'skip_second');
        }
        ctx.text('ORDER_DONE'); ctx.stop();
      },
    });
    const reload = async () => {
      await fx.evaluate("localStorage.setItem('wcw.shellMode','classic'); localStorage.setItem('wcw.lastSession','" + fx.sid + "'); location.reload(); true");
      await sleep(600);
      return fx.waitForEval("window.state?.currentSession?.id === '" + fx.sid + "'", 200);
    };
    ok(await reload(), 'selected session opened');
    await fx.evaluate("(() => { const input = document.querySelector('#promptInput'); input.value = 'Apply selected skills'; input.dispatchEvent(new Event('input', { bubbles: true })); document.querySelector('#sendBtn').click(); return true; })()");
    const states = "[...document.querySelectorAll('.skill-progress li')].map(n=>n.dataset.state).join(',')";
    ok(await fx.waitForEval(states + " === 'completed,pending'", 200), 'live status before next skill');
    release();
    ok(await fx.waitForEval(states + " === 'completed,skipped' && document.body.textContent.includes('ORDER_DONE')", 200), 'live status after last receipt');
    ok(await fx.waitForEval("window.state.currentSession?.messages?.at(-1)?.skillProgress?.length === 2", 150), 'assistant snapshot received');
    await reload();
    ok(await fx.waitForEval(states + " === 'completed,skipped'", 150), 'history retains status after reload');
    ok(count === 5, 'exactly four tool rounds and one answer');
    ok(!fx.exceptions.length && !fx.consoleErrors.length, 'clean browser ' + fx.exceptions.slice(0, 2).join(' '));
  } catch (error) { t.fail(error.stack || String(error)); }
  finally { release(); if (fx) await fx.close(); }
  t.done({ exit: true });
})();
