'use strict';
// The invented world of the two browser tests of the new look (next-look.browser, next-look-steward.browser): seven threads, four of them in one task; a service that answers,
// asks or goes on for ever, by the word that was typed; and how one reads the list and presses its lines.
const fs = require('fs');
const path = require('path');
const { startBrowserFixture, sleep } = require('./browser-fixture');

const PUBLIC = path.join(__dirname, '..', '..', 'ruyi-workbench', 'app', 'public');
const zh = JSON.parse(fs.readFileSync(path.join(PUBLIC, 'locales', 'zh-CN.json'), 'utf8')), en = JSON.parse(fs.readFileSync(path.join(PUBLIC, 'locales', 'en-US.json'), 'utf8'));

// 'hang', 'ask', 'late', 'mull' as the whole of what was typed: a thread that goes on for ever, one that asks, one that takes a while, the steward who thinks for ever.
// hangs: the steward thinks for ever, too, when he is told about the thread 检查. mulls: how often he began to.
// does: { tool, args, back }: in his next answer the steward calls this tool; back is what he gets for it.
const his = { hangs: false, mulls: 0, does: null };
const provider = async ctx => {
  const last = [...ctx.messages].reverse().find(message => message && message.role === 'user'), words = typeof last?.content === 'string' ? last.content : (last?.content || []).map(part => part.text || '').join('\n');
  const asks = what => !ctx.answered && new RegExp(`^\\s*${what}\\s*$`, 'm').test(words);   // the line that was typed, not the word somewhere in what a thread hears about others
  if (asks('mull') || (his.hangs && /^- \[\d+\] \S+ · 线程「检查」/m.test(words))) { his.mulls += 1; ctx.text('我想一想。'); await new Promise(resolve => setTimeout(resolve, 600000)); return; }   // the steward: asked by the person, or told about a thread
  if (his.does && ctx.messages.at(-1)?.role === 'tool') { his.does.back = String(ctx.messages.at(-1).content || ''); his.does = null; }
  if (his.does && /^\s*do it\s*$/m.test(words)) return ctx.toolCall(his.does.tool, his.does.args);
  if (asks('hang')) { ctx.text('开工了。'); await new Promise(resolve => setTimeout(resolve, 600000)); return; }
  if (asks('ask')) return ctx.toolCall('request_user_input', { questions: [{ id: 'q', header: '首页', question: '用哪一版？', answerMode: 'single', options: [{ id: 'a', label: '甲' }, { id: 'b', label: '乙' }] }] });
  if (asks('late')) await sleep(2500);
  ctx.text('好了，都做完了。'); ctx.stop();
};
const LINES = `[...document.querySelectorAll('#railList li.steward-board-thread[data-session-id]')].filter(li => li.getClientRects().length).map(li => { const title = li.querySelector('.steward-board-thread-title'), mark = li.querySelector('.rail-mark'), word = li.querySelector('.rail-word'), box = li.getBoundingClientRect(), list = document.getElementById('railList'); return { id: li.dataset.sessionId, name: title.textContent, said: title.getAttribute('aria-label'), mark: mark?.dataset.mark || '', kind: word?.dataset.word || '', word: word?.textContent || '', y: Math.round(box.top + list.scrollTop), bold: li.classList.contains('is-need'), marks: [...li.querySelectorAll('.steward-tcard-dot, .steward-tcard-bar, .rail-origin, .steward-board-pill, .steward-health-badge')].filter(node => node.getClientRects().length).length }; })`;

// The thread beside the steward is the workbench itself, standing at the right of his talk or over it (js/thread-beside.js): the id of that thread, or ''.
const BESIDE = `(document.documentElement.matches('[data-shell-mode="steward"][data-beside]') && document.getElementById('promptInput').checkVisibility({ visibilityProperty: true }) ? window.state.currentSession?.id || '' : '')`;

async function openNextLookPage({ ok, prefix, config = {}, observeRequest, provider: own, ...more }) {
  const ids = {};
  const fx = await startBrowserFixture({ ok, prefix, width: 1280, height: 800, provider: async ctx => { observeRequest?.(ctx.body); if (await own?.(ctx)) return undefined; return provider(ctx); }, config: { theme: 'light', uiMode: undefined, ...config }, ...more,
    prepare: async f => {
      const make = async (title, cwd = f.work) => (await f.request('POST', '/api/sessions', { title, cwd }))?.json?.session?.id;
      for (const title of ['旧事一', '旧事二', '独自一条']) { ids[title] = await make(title); await f.request('POST', '/api/chat/stream', { sessionId: ids[title], message: '说一句', cwd: f.work }, 60000); }
      const mission = (await f.request('POST', '/api/missions', { title: '官网改版' }))?.json?.mission?.missionId;
      for (const title of ['首页', '翻译', '检查', '坏掉的']) {
        const cwd = path.join(f.work, title); fs.mkdirSync(cwd, { recursive: true }); ids[title] = await make(title, cwd);
        await f.request('POST', `/api/missions/${encodeURIComponent(mission)}/threads`, { action: 'attach', sessionId: ids[title] });
      }
    } });
  const run = (title, message) => fx.request('POST', '/api/chat/stream', { sessionId: ids[title], message, cwd: path.join(fx.work, title) }, 600000);
  const lines = () => fx.evaluate(LINES), line = async title => (await lines()).find(one => one.id === ids[title]);
  const until = (title, kind) => fx.waitForEval(`(${LINES}).some(one => one.id === '${ids[title]}' && one.kind === '${kind}') || null`, 300);
  // The list comes after the page, on a busy computer seconds after it. A thread that was read has gone back into its task, and where that is folded a hand unfolds it first.
  const press = async title => {
    const row = `document.querySelector('#railList li[data-session-id="${ids[title]}"] .steward-board-thread-title')`;
    await fx.waitForEval(`${row} ? 1 : (document.querySelector('.rail-job-fold[aria-expanded="false"]')?.click(), null)`, 300); return fx.evaluate(`${row}.click(), true`);
  };
  const steward = async () => (await fx.request('GET', '/api/sessions/steward'))?.json?.execution?.phase || '', state = async () => (await fx.request('GET', '/api/steward/state'))?.json || {};
  const wait = async (what, tries = 100) => { for (let i = 0; i < tries; i++) { const got = await what(); if (got) return got; await sleep(100); } return null; };
  // What a hand would hit: is it there, can it be pressed, on what ground does it stand.
  const hit = selector => fx.evaluate(`(() => { const node = [...document.querySelectorAll(${JSON.stringify(selector)})].find(one => one.getClientRects().length); if (!node) return ''; const box = node.getBoundingClientRect(), top = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2); return top === node || node.contains(top) ? 'yes' : 'covered by ' + (top?.id || top?.className || 'nothing'); })()`);
  return { fx, ids, run, lines, line, until, press, steward, state, wait, hit };
}

module.exports = { BESIDE, LINES, en, his, openNextLookPage, zh };
