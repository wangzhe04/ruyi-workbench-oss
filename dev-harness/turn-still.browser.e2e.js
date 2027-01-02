#!/usr/bin/env node
'use strict';
require('./lib/self-isolate-home.js');
// A turn goes on, and the person is at something: he has opened a step, marked words, has the focus on a card, reads further up.
// Nothing of that closes, is lost or moves away while steps fold and words are formatted, nor when the turn ends. Real page, real
// layout; the stream of the turn is fed by this file (the page asks /api/chat/say as always).
//   T1 an opened step stays open and in sight, the ones around it fold; at the end as well
//   T2 marked words and the focus stay on their step
//   T3 whoever reads further up: his line does not move by a pixel, while steps above and below fold, and at the end
//   T4 whoever follows the end is at the end
//   T6 an answer that he reads from its beginning while it still grows: when it is formatted, his line does not move
//   T7 words that he has marked in what is being written stay marked when the stretch is over, and are formatted when he lets go. Words that
//      come together with the end of the stretch are there at once
//   T8 a thought that he reads further up stays where he is and open; one that he does not touch is followed, however fast it comes
//   T10 a turn that is stopped, T11 one that was started elsewhere (both with the real server): their row becomes the stored one, and it is
//      the same row. What he has opened stays open, the focus stays on its step, his line does not move. If only the focus was on a step,
//      the step stays in its place and nothing opens (T10b, T11b)
//   T12 the same in the second turn of a thread, with a step open in the first answer as well: each answer keeps its own
//   T13 with a helper in the turn: a step before it stays open, and so does one of the helper's own, until he leaves the thread
//   T14 a plan: its words open and shut with the keyboard, before and after it is decided, and his line stays where it is when it folds
//   T15 a team: a card that he has shut stays shut, words that he has marked in what a helper found stay marked, up to the end of the turn
//   T16 a team in the background above the line that he reads: helpers begin, one fails and opens, the lines of the tray come and go, the turn
//      ends, the team ends. His line does not move in any picture
//   T5 English, a narrow window: the same folds, nothing wider than the window
// Last line: `TURN STILL BROWSER E2E: ALL PASS`.
const { startBrowserFixture, sleep } = require('./lib/browser-fixture');
const { createRunner } = require('./lib/harness');
const runner = createRunner('TURN STILL BROWSER'), { ok } = runner, q = JSON.stringify;

const FEED = `(() => { const real = window.fetch, enc = new TextEncoder(); let out = null;
  window.fetch = async (input, init) => { if (window.__atWork && String(input && input.url || input).endsWith('/background')) return new Response(JSON.stringify({ ok: true, items: window.__atWork }), { headers: { 'content-type': 'application/json' } });
    if (window.__real || !String(input && input.url || input).includes('/api/chat/say')) return real.call(window, input, init);
    return new Response(new ReadableStream({ start(c) { out = c; window.__turns = (window.__turns || 0) + 1; } }), { headers: { 'content-type': 'application/x-ndjson' } }); };
  const frames = n => new Promise(done => { const next = () => (n-- ? requestAnimationFrame(next) : setTimeout(done, 0)); next(); });
  window.__hear = async (...events) => { for (const event of events) { out.enqueue(enc.encode(JSON.stringify({ traceId: 'r', ...event }) + '\\n')); await frames(1); } await frames(2); return true; };
  window.__over = async () => { await window.__hear({ type: 'turn_summary', filesChanged: [] }, { type: 'result', ok: true }); out.close(); return true; };
  window.__hearAtOnce = async (...events) => { out.enqueue(enc.encode(events.map(event => JSON.stringify({ traceId: 'r', ...event }) + '\\n').join(''))); await frames(3); return true; };
  // How the row is put together: d done, e failed, r running, (…) a fold, […] the record of a stretch, t a thought, w words.
  window.__shape = () => { const signs = { ok: 'd', err: 'e' }, say = host => [...host.children].map(n => n.matches('.turn-narrative') ? say(n) : n.matches('.tool-card') ? signs[['ok', 'err'].find(name => n.querySelector('.tc-status').classList.contains(name))] || 'r'
      : n.matches('.tool-group') ? '(' + say(n.querySelector('.tool-group-body')) + ')' : n.matches('.narrative-process-group') ? '[' + say(n.querySelector('.narrative-process-body')) + ']' : n.matches('.thinking') ? 't' : n.matches('.bubble') ? 'w' : '').join('');
    return say([...document.querySelectorAll('#messages .message.assistant')].at(-1).querySelector('.msg-main')); };
  window.__card = id => [...document.querySelectorAll('#messages .tool-card')].find(n => n.querySelector('.tc-arg').textContent === id);
})()`;
const says = text => ({ type: 'assistant_delta', text }), thinks = text => ({ type: 'thinking_delta', text }), uses = id => ({ type: 'tool_use', id, name: 'file_read', input: { path: id }, batchId: id }), gets = (id, isError = false) => ({ type: 'tool_result', id, content: { ok: !isError, text: `what is in ${id}\n`.repeat(12) }, isError });
const steps = (...ids) => ids.flatMap(id => [uses(id), gets(id)]), long = Array.from({ length: 30 }, (_, i) => `Line ${i} of the answer so far.`).join('\n\n') + '\n\n';

// The made-up model of T10 to T13: three steps, the second fails, then words; it goes on when the file lets it. Or three that all go well, the
// file lets it go on after the first one, too. Or two steps, then a helper with three of its own.
let gate = null, held = 0;
const letGo = () => { gate?.(); gate = null; }, waits = () => new Promise(go => { gate = go; held += 1; });
async function waitForHold(after) {
  for (let i = 0; i < 400 && (!gate || held <= after); i++) await sleep(50);
  if (!gate || held <= after) throw new Error('The model did not reach the next pause');
}
async function model(c) {
  const at = c.messages.findLastIndex(row => row.role === 'user'), step = c.messages.slice(at).filter(row => row.role === 'assistant').length;
  const asked = JSON.stringify(c.messages[at]?.content || ''), reads = (path, id) => c.toolCall('file_read', { path }, id + '_' + c.messages.length);
  if (/helper, please/.test(asked)) {
    if (step < 2) return reads(step ? 'here.txt' : 'missing.txt', 'own');
    if (step === 2) return c.toolCall('orchestrate_agents', { task: 'look into it', agentKey: 'finder', toolTier: 'read' }, 'crew');
    c.text(long); await waits(); c.text('The end.'); return c.stop();
  }
  if (/look into it/.test(asked) && step < 3) return reads(`inner${step}.txt`, 'inner');
  if (/one by one/.test(asked) && step < 3) { if (step === 1) await waits(); return c.toolCall('file_read', { path: 'here.txt' }, 'good_' + c.messages.length); }
  if (!/three steps|one by one/.test(asked)) { c.text('Fine.'); return c.stop(); }
  if (step < 3) { if (step === 2) c.text(long); return c.toolCall('file_read', { path: step === 1 ? 'missing.txt' : 'here.txt' }, 'call_' + c.messages.length); }
  c.text(long); if (!/at once/.test(asked)) await waits(); c.text('The end.'); return c.stop();
}

(async () => {
  let fx = null;
  try {
    fx = await startBrowserFixture({ ok, provider: model, prefix: 'ruyi-turn-still-', width: 1280, height: 800, config: { newLook: false, stewardEnabledV1: false, permissionMode: 'bypass', uiMode: 'pro', theme: 'light', desktopMcp: { enabled: false, autodetect: false } } });
    const ev = fx.evaluate, until = expression => fx.waitForEval(expression, 250), hear = (...events) => ev(`window.__hear(...${q(events)})`), shape = () => ev('window.__shape()');
    await fx.cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: FEED }); await fx.reload(); await fx.setLens('classic');
    // A new thread, and it is there: on a busy computer that takes longer than half a second.
    const fresh = async () => {
      const was = await ev(`window.state.currentSession?.id || ''`); await ev(`document.getElementById('newSessionBtn')?.click(), true`);
      if (!await until(`window.state.currentSession?.id && window.state.currentSession.id !== ${q(was)} && !document.querySelector('#messages .message') ? 1 : null`)) throw new Error('no new thread');
      await sleep(100);
    };
    const begin = async () => {
      const before = await ev('window.__turns || 0'); await fresh();
      await ev(`(() => { const box = document.getElementById('promptInput'); box.value = 'go'; box.dispatchEvent(new Event('input', { bubbles: true })); document.getElementById('sendBtn').click(); return true; })()`);
      if (!await until(`(window.__turns || 0) > ${before} && window.state.streaming ? 1 : null`)) throw new Error('no turn began');
    };
    const over = async () => { await ev('window.__over()'); await until('window.state.streaming ? null : 1'); await ev('new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done(true))))'); };
    const seen = id => ev(`(() => { const n = window.__card(${q(id)}); return { there: n.checkVisibility(), open: n.open, in: n.closest('.tool-group, .narrative-process-group')?.className || '' }; })()`);

    /* ── T1 ── */
    await begin(); await hear(...steps('a', 'b')); await hear(gets('x', true)); await hear(uses('bad'), gets('bad', true), ...steps('mine'));
    await ev(`window.__card('mine').querySelector('summary').click(), true`); await hear(...steps('c', 'd', 'e'));
    let now = await seen('mine'), how = await shape(); ok(now.there && now.open && !now.in && how === '(dd)ed(ddd)', `T1a the opened step is open and in sight, the others are folded (got ${q([now, how])})`);
    await hear(says('Done.')); await over(); now = await seen('mine'); how = await shape(); ok(now.there && now.open, `T1b and still at the end of the turn (got ${q([now, how])})`);

    /* ── T2 ── */
    await begin(); await hear(...steps('m1')); await ev(`window.__card('m1').querySelector('summary').click(), true`);
    await ev(`(() => { const pre = [...window.__card('m1').querySelectorAll('pre')].at(-1), at = document.createRange(); at.selectNodeContents(pre); const s = getSelection(); s.removeAllRanges(); s.addRange(at); window.__marked = s.toString(); return window.__marked.length; })()`);
    await hear(...steps('m2', 'm3', 'm4'), thinks('And now?'), says('An answer.')); ok(await ev('getSelection().toString() === window.__marked && window.__marked.length > 100'), 'T2a the marked words are still marked');
    await over(); ok(await ev('getSelection().toString() === window.__marked'), 'T2b also when the turn is over'); await ev('getSelection().removeAllRanges(), true');
    await begin(); await hear(...steps('f0'), gets('none'), ...steps('f1')); await hear(uses('f2')); await ev(`window.__card('f2').querySelector('summary').focus({ preventScroll: true }), true`); await hear(gets('f2'), ...steps('f3', 'f4')); const focus = `document.activeElement === window.__card('f2').querySelector('summary') && window.__card('f2').checkVisibility()`;
    ok(await ev(focus), 'T2c the focus stays on its step'); await over(); ok(await ev(focus), 'T2d also when the turn is over'); await ev('document.activeElement.blur(), true');

    /* ── T3 ── */
    await begin(); await hear(...['1', '2', '3', '4', '5', '6'].flatMap(id => [uses(id), gets(id, id !== '6')]), says(long)); await hear(...steps('8', '9'), says(long));   // five that failed: a row for each, until the turn ends
    const line = `[...document.querySelectorAll('#messages .message.assistant:last-child .bubble p')][8]`, top = () => ev(`Math.round(${line}.getBoundingClientRect().top * 10) / 10`);
    await ev(`(() => { const box = document.getElementById('messages'); box.dispatchEvent(new WheelEvent('wheel', { deltaY: -40, bubbles: true, cancelable: true })); return true; })()`); await sleep(400);
    await ev(`(() => { const box = document.getElementById('messages'); box.scrollTop += ${line}.getBoundingClientRect().top - box.getBoundingClientRect().top - 60; return true; })()`); await sleep(200);
    const stood = await top(), height = await ev(`document.getElementById('messages').scrollHeight`);
    await hear(...steps('10', '11', '12'), thinks('Think.'), ...steps('13'), says('The end.')); ok(await top() === stood, `T3a while it goes on (stood at ${stood}, now ${await top()})`);
    await over(); await sleep(200); const left = await ev(`document.getElementById('messages').scrollHeight`);
    ok(await top() === stood && left !== height, `T3b when the turn ends and the steps above are folded (stood at ${stood}, now ${await top()}; the thread was ${height} high, now ${left})`);

    /* ── T4 ── */
    await begin(); await hear(...steps('1', '2', '3', '4'), says(long), ...steps('5', '6', '7'), says(long)); const end = `(() => { const box = document.getElementById('messages'); return Math.round(box.scrollHeight - box.scrollTop - box.clientHeight); })()`;
    ok(await ev(end) <= 1, `T4a at the end while it goes on (${await ev(end)} px left)`); await over(); ok(await ev(end) <= 1, `T4b and afterwards (${await ev(end)} px left)`);

    /* ── T6 ── */
    const answer = Array.from({ length: 24 }, (_, i) => `## Part ${i}\n\nThis is **paragraph ${i}** of the answer, with \`code ${i}\` and a [link](https://example.com/${i}).\n\n- first point of ${i}\n- second point of ${i}\n\n1. one of ${i}\n\n`).join('');
    await begin(); await hear(says(answer.slice(0, 900)), says(answer.slice(900))); await ev(`(() => { document.getElementById('messages').dispatchEvent(new WheelEvent('wheel', { deltaY: -40, bubbles: true, cancelable: true })); return true; })()`); await sleep(400);
    const place = words => `(() => { const walk = document.createTreeWalker(document.querySelector('#messages .message.assistant:last-child .bubble'), NodeFilter.SHOW_TEXT); for (let node; (node = walk.nextNode());) { const at = node.data.indexOf(${q(words)}); if (at < 0) continue; const range = document.createRange(); range.setStart(node, at); range.setEnd(node, at + 1); return Math.round(range.getBoundingClientRect().top); } return null; })()`;
    for (const [name, words] of [['a paragraph', 'of the answer, with'], ['a heading', 'Part 14'], ['a point', 'second point of 9'], ['a numbered line', 'one of 17']]) {
      if (name !== 'a paragraph') { await begin(); await hear(says(answer)); await ev(`(() => { document.getElementById('messages').dispatchEvent(new WheelEvent('wheel', { deltaY: -40, bubbles: true, cancelable: true })); return true; })()`); await sleep(400); }
      const said = name === 'a paragraph' ? 'paragraph 12' : words;
      await ev(`(() => { const box = document.getElementById('messages'); box.scrollTop += ${place(said)} - box.getBoundingClientRect().top - 4; return true; })()`); await sleep(200);
      const was = await ev(place(said)); await hear(uses('k'), gets('k')); const is = await ev(place(said)), formatted = await ev(`document.querySelectorAll('#messages .message.assistant:last-child .bubble h2').length`);
      ok(formatted === 24 && Math.abs(is - was) <= 3, `T6 ${name} (stood at ${was}, now ${is})`); await over(); ok(Math.abs(await ev(place(said)) - was) <= 3, `T6b ${name}, at the end of the turn (${await ev(place(said))})`);
    }

    /* ── T7 ── */
    await begin(); await hear(says('Some **important** words.\n\nAnd more of them.')); const bubble = `document.querySelector('#messages .message.assistant:last-child .bubble')`;
    await ev(`(() => { const node = ${bubble}.firstChild, range = document.createRange(); range.setStart(node, 7); range.setEnd(node, 16); const s = getSelection(); s.removeAllRanges(); s.addRange(range); return s.toString(); })()`);
    const chosen = await ev('getSelection().toString()'); await hear(...steps('q')); await over();
    ok(chosen === 'important' && await ev('getSelection().toString()') === chosen && await ev(`${bubble}.querySelector('strong') === null`), `T7a still marked when the turn is over (got ${q([chosen, await ev('getSelection().toString()')])})`);
    await ev('getSelection().removeAllRanges(), true'); await sleep(100); ok(await ev(`${bubble}.querySelector('strong')?.textContent === 'important' && ${bubble}.querySelectorAll('p').length === 2`), 'T7b let go: formatted');
    await begin(); await hear(says('Some **important** words.')); await ev(`(() => { const node = ${bubble}.firstChild, range = document.createRange(); range.setStart(node, 7); range.setEnd(node, 16); const s = getSelection(); s.removeAllRanges(); s.addRange(range); return true; })()`);
    await ev(`window.__hearAtOnce(...${q([says(' And the last ones.'), ...steps('q2')])})`); const whole = await ev(`[${bubble}.textContent, getSelection().toString()]`);
    ok(q(whole) === q(['Some **important** words. And the last ones.', 'important']), `T7c words that came together with the next step are there, and his are still marked (got ${q(whole)})`);
    await ev('getSelection().removeAllRanges(), true'); await sleep(100); ok(await ev(`${bubble}.innerText.trim() === 'Some important words. And the last ones.'`), 'T7d let go: formatted'); await over();

    /* ── T8 ── */
    const thought = n => thinks(Array.from({ length: n }, (_, i) => `I think about thing ${i}.`).join('\n') + '\n'), body = `document.querySelector('#messages .message.assistant:last-child .think-body')`;
    await begin(); await hear(thought(30), thought(8), thought(12)); const inside = `(() => { const n = ${body}; return Math.round(n.scrollHeight - n.scrollTop - n.clientHeight); })()`;
    ok(await ev(inside) <= 1, `T8a many lines at once: still at its end (${await ev(inside)} px left)`);
    await ev(`(${body}.scrollTop = 100, true)`); await hear(thought(6), thought(6)); await hear(uses('z'), gets('z'), says('Good.')); const open = await ev(`({ open: ${body}.parentNode.open, top: ${body}.scrollTop })`);
    ok(open.open && open.top === 100, `T8b he reads further up in it: it stays there, and open when it is over (got ${q(open)})`);
    await hear(thinks('Short.'), uses('y')); ok(await ev(`[...document.querySelectorAll('#messages .message.assistant:last-child .thinking')].at(-1).open === false`), 'T8c one that he does not touch closes'); await over();

    /* ── T14 ── */
    const plan = `document.querySelector('#messages .message.assistant:last-child .plan-card')`, planOpen = `${plan}.querySelector('details').open`, press = async () => { await fx.enter(); await sleep(60); };
    await begin(); await hear({ type: 'meta', engine: 'openai', providerLabel: 'Fake' }, says(long), { type: 'plan', planId: 'p1', markdown: 'PLAN:\n\n' + Array.from({ length: 25 }, (_, i) => `${i + 1}. step ${i + 1}`).join('\n') }); await ev(`(${plan}.querySelector('summary').focus({ preventScroll: true }), true)`);
    const steady = [await ev(planOpen)]; await press(); steady.push(await ev(planOpen)); await press(); steady.push(await ev(planOpen));
    ok(q(steady) === '[true,false,true]' && await ev(`${plan}.querySelectorAll('.plan-card-foot button').length === 3 && ${plan}.querySelector('summary').textContent.includes('Fake')`), `T14a while it waits: open, with three buttons, and Enter folds and opens its words (got ${q(steady)})`);
    await ev(`(${plan}.querySelector('.plan-card-foot .primary').focus({ preventScroll: true }), true)`); await hear({ type: 'plan_decision', planId: 'p1', decision: 'approve' });
    ok(await ev(`!${planOpen} && !${plan}.querySelector('button') && document.activeElement === ${plan}.querySelector('summary')`), 'T14b decided: one line without buttons, and the keyboard is still at the card');
    await press(); await hear(...steps('p1', 'p2'), says('Done.')); await over(); ok(await ev(`${planOpen} && ${plan}.querySelector('.plan-card-body').checkVisibility() && document.activeElement === ${plan}.querySelector('summary')`), 'T14c he has opened its words again: they stay open to the end of the turn');
    await begin(); await hear({ type: 'plan', planId: 'p2', markdown: 'PLAN:\n\n' + Array.from({ length: 25 }, (_, i) => `${i + 1}. step ${i + 1}`).join('\n') }); await ev(`(() => { document.getElementById('messages').dispatchEvent(new WheelEvent('wheel', { deltaY: -40, bubbles: true, cancelable: true })); const box = document.getElementById('messages'); box.scrollTop += ${plan}.querySelector('.plan-card-foot').getBoundingClientRect().top - box.getBoundingClientRect().top - 100; return true; })()`); await sleep(300);
    const wasHigh = await ev(`document.getElementById('messages').scrollHeight`); await hear({ type: 'plan_decision', planId: 'p2', decision: 'approve' }); const seenPlan = await ev(`(() => { const box = document.getElementById('messages').getBoundingClientRect(), at = ${plan}.getBoundingClientRect(); return { folded: !${planOpen}, inView: at.bottom > box.top && at.top < box.bottom, shorter: document.getElementById('messages').scrollHeight < ${wasHigh} }; })()`);
    ok(seenPlan.folded && seenPlan.inView && seenPlan.shorter, `T14d he stands at its buttons: when it folds the card is still in front of him (got ${q(seenPlan)})`); await over();

    /* ── T15 ── */
    const helper = (id, more) => ({ type: 'subagent', id, state: 'start', task: 'look at ' + id, agentKey: id, runId: 'run1', ...more }), found = (id, more) => helper(id, { state: 'end', ok: true, result: `what ${id} found\n`.repeat(6), resultChars: 90, ...more }), run1 = (state, more) => ({ type: 'agent_workflow', id: 'run1', state, ...more });
    const team = `document.querySelector('#messages .message.assistant:last-child .crew-card')`, one = id => `${team}.querySelector('.subagent-card[data-agent-key="${id}"]')`;
    await begin(); await hear(uses('crew'), run1('start', { nodeCount: 3, concurrency: 2 }), helper('h1'), helper('h2'), found('h1')); await ev(`(${one('h1')}.querySelector('summary').click(), ${one('h2')}.querySelector('summary').click(), ${one('h2')}.querySelector('summary').click(), true)`);
    await ev(`(() => { const pre = ${one('h1')}.querySelector('pre'), at = document.createRange(); at.selectNodeContents(pre); const s = getSelection(); s.removeAllRanges(); s.addRange(at); window.__marked = s.toString(); return true; })()`);
    await hear(found('h2', { ok: false, result: 'it broke' }), helper('h3'), found('h3'), run1('end', { status: 'partial', succeeded: 2, failed: 1 }), { type: 'tool_result', id: 'crew', content: { ok: true, kind: 'agent_envelope', runId: 'run1', nodes: ['h1', 'h2', 'h3'].map(id => ({ nodeId: id, status: id === 'h2' ? 'failed' : 'succeeded', artifacts: [id + '.md'] })) } }, says('So.')); await over();
    const crewNow = await ev(`({ open: ['h1', 'h2', 'h3'].map(id => ${team}.querySelector('.subagent-card[data-agent-key="' + id + '"]').open), marked: getSelection().toString() === window.__marked && window.__marked.length > 50, team: ${team}.open, says: ${team}.querySelector('.sa-status').textContent })`);
    ok(q(crewNow.open) === '[true,false,false]' && crewNow.marked && crewNow.team, `T15 what he opened is open, what he shut is shut though that helper failed, and his words are marked (got ${q(crewNow)})`); await ev('getSelection().removeAllRanges(), true');

    /* ── T16 ── */
    const away = { background: true }, tray = items => ev(`(window.__atWork = ${q(items)}, true)`), working = names => [{ id: 'run:run1', runId: 'run1', kind: 'run', name: 'Four', status: 'running', startedAt: new Date().toISOString(), helpers: names.map(id => ({ id, label: 'look at ' + id, status: 'running' })) }];
    await tray(working([])); await begin(); await hear(uses('crew'), run1('start', { nodeCount: 5, concurrency: 2, ...away }), helper('h1', away), helper('h2', away), { type: 'tool_result', id: 'crew', content: { ok: true, accepted: true, background: true, runId: 'run1', nodes: ['h1', 'h2', 'h3', 'h4', 'h5'] } }, says(long), ...steps('k1'), says(long));
    await ev(`(() => { document.getElementById('messages').dispatchEvent(new WheelEvent('wheel', { deltaY: -40, bubbles: true, cancelable: true })); return true; })()`); await sleep(400);
    const reads = place('Line 12 of the answer'); await ev(`(() => { const box = document.getElementById('messages'); box.scrollTop += ${reads} - box.getBoundingClientRect().top - 60; return true; })()`); await sleep(200);
    await ev(`(() => { window.__stage = 'before'; window.__stood = []; const look = () => { if (window.__stage === 'over') return; const at = ${reads}; if (window.__stood.at(-1)?.[1] !== at) window.__stood.push([window.__stage, at]); requestAnimationFrame(look); }; look(); return true; })()`);
    const stage = async (name, act) => { await ev(`(window.__stage = ${q(name)}, true)`); await act(); await sleep(150); }, lines = `${team}.querySelectorAll('.bg-helper').length`, heights = [], tall = async () => heights.push(await ev(`Math.round(${team}.getBoundingClientRect().height)`));
    await tall(); await stage('the lines of the tray', async () => { await tray(working(['h1', 'h2', 'h3', 'h4', 'h5'])); await until(`${lines} === 5 ? 1 : null`); }); await tall();   // the page asks for them when the thread changes, and every three seconds while somebody works
    await stage('one begins beside the lines', () => hear(helper('h5', away), found('h5', away))); await tall(); const beside = await ev(`${one('h5')}.checkVisibility()`);
    await stage('the lines go', async () => { await tray([]); await until(`${lines} === 0 ? 1 : null`); }); await tall();
    await stage('helpers begin', () => hear(found('h1', away), helper('h3', away), helper('h4', away))); await tall();
    await stage('one fails and opens', () => hear(found('h3', { ok: false, result: 'it broke\\n'.repeat(8), ...away }))); await tall();
    await stage('the team brings back', () => hear(run1('end', { status: 'partial', succeeded: 4, failed: 1, ...away }), uses('wait'), { type: 'tool_result', id: 'wait', content: { ok: true, runs: [{ ok: false, kind: 'agent_envelope', runId: 'run1', status: 'partial', live: false, nodes: ['h1', 'h2', 'h3', 'h4', 'h5', 'h6'].map(id => ({ nodeId: id, status: id === 'h6' ? 'blocked' : id === 'h1' ? 'failed' : 'succeeded', summary: 'x', error: id === 'h6' ? 'blocked' : id === 'h1' ? 'it did not look\nat all' : undefined, artifacts: [id + '.md'] })) }] } })); await tall();
    await stage('the turn ends', over); await tall(); await ev(`(window.__stage = 'over', window.__atWork = null, true)`);
    const stood16 = await ev('window.__stood'), rows16 = stood16.map(([, at]) => at); ok(rows16.every(Number.isFinite) && Math.max(...rows16) - Math.min(...rows16) <= 1 && new Set(heights).size > 4 && !beside, `T16 his line stands still below a team at work (the card was ${heights.join(', ')} high; got ${q(stood16)})`);

    /* ── T10, T11 ── */
    require('node:fs').writeFileSync(require('node:path').join(fx.work, 'here.txt'), 'what is in it\n'.repeat(20)); await ev('window.__real = true');
    for (const [name, elsewhere] of [['T10 stopped', false], ['T11 started elsewhere', true]]) {
      await fresh(); const id = await ev('window.state.currentSession.id');
      if (elsewhere) void fx.request('POST', '/api/chat/say', { sessionId: id, message: 'three steps, please', whenIdle: 'run' }, 60000);
      else await ev(`(() => { const box = document.getElementById('promptInput'); box.value = 'three steps, please'; box.dispatchEvent(new Event('input', { bubbles: true })); document.getElementById('sendBtn').click(); return true; })()`);
      const row = `document.querySelector('#messages .message.assistant:last-child')`;
      await until(`${row}?.querySelectorAll('.tool-card .tc-status.ok, .tool-card .tc-status.err').length === 3 && [...${row}.querySelectorAll('.bubble')].at(-1).textContent.includes('Line 29') ? 1 : null`); await sleep(300);
      const second = `${row}.querySelectorAll('.tool-card')[1]`; await ev(`(() => { document.getElementById('messages').dispatchEvent(new WheelEvent('wheel', { deltaY: -40, bubbles: true, cancelable: true })); ${second}.querySelector('summary').click(); ${second}.querySelector('summary').focus({ preventScroll: true }); return true; })()`); await sleep(300);
      const words = place('Line 3 of the answer'); await ev(`(() => { const box = document.getElementById('messages'); box.scrollTop += ${words} - box.getBoundingClientRect().top - 200; return true; })()`); await sleep(200);
      const was = await ev(words), live = await ev(`(() => {
        const row = window.__liveRow = ${row}, range = document.createRange(), selection = getSelection();
        range.selectNodeContents(row.querySelector('.bubble p') || row.querySelector('.bubble')); selection.removeAllRanges(); selection.addRange(range);
        window.__selectedLine = selection.toString(); return !row.dataset.messageKey;
      })()`); if (elsewhere) letGo(); else await ev(`document.getElementById('sendBtn').click(), true`);
      await until(`${row}?.dataset.messageKey && !window.state.streaming ? 1 : null`); letGo(); await sleep(500);
      const after = await ev(`({ stored: Boolean(${row}.dataset.messageKey), open: ${second}.open, seen: ${second}.checkVisibility(), focus: document.activeElement === ${second}.querySelector('summary') })`), is = await ev(words);
      ok(live && after.stored && after.open && after.seen && after.focus, `${name}: the opened step is open in the stored row, with the focus (got ${q([live, after])})`); ok(Math.abs(is - was) <= 3, `${name}: the line stands where it was (${was}, now ${is})`);
      ok(await ev(`window.__liveRow === ${row} && !!window.__selectedLine && getSelection().toString() === window.__selectedLine`), `${name} keeps the row and the selected words`);
      await ev('getSelection().removeAllRanges(), window.__liveRow = null, true');
    }
    for (const [name, elsewhere] of [['T10b stopped', false], ['T11b started elsewhere', true]]) {
      await fresh(); const before = held, row = `document.querySelector('#messages .message.assistant:last-child')`, first = `${row}.querySelector('.tool-card')`, done = n => until(`${row}?.querySelectorAll('.tool-card .tc-status.ok').length === ${n} ? 1 : null`);
      if (elsewhere) void fx.request('POST', '/api/chat/say', { sessionId: await ev('window.state.currentSession.id'), message: 'one by one, please', whenIdle: 'run' }, 60000);
      else await ev(`(() => { const box = document.getElementById('promptInput'); box.value = 'one by one, please'; box.dispatchEvent(new Event('input', { bubbles: true })); document.getElementById('sendBtn').click(); return true; })()`);
      await done(1); await waitForHold(before); await ev(`(${first}.querySelector('summary').focus({ preventScroll: true }), true)`); letGo(); await done(3); await until(`${row}.textContent.includes('Line 29') ? 1 : null`); await sleep(300);
      const was = [await shape(), await ev(`document.activeElement === ${first}.querySelector('summary')`)]; await waitForHold(before + 1); if (elsewhere) letGo(); else await ev(`document.getElementById('sendBtn').click(), true`);
      await until(`${row}?.dataset.messageKey && !window.state.streaming ? 1 : null`); letGo(); await sleep(500);
      const is = [await shape(), await ev(`(() => { const at = document.activeElement; return at.tagName === 'SUMMARY' && at.checkVisibility() && Boolean(${row}.dataset.messageKey) && at.parentNode.contains(${first}); })()`), await ev(`${row}.querySelectorAll('.tool-card[open], .tool-group[open], .narrative-process-group[open]').length`)];
      ok(q([was, is]) === '[["d(dd)w",true],["d(dd)w",true,0]]', `${name}: the focus is on a step that is shut: it stays there, and nothing has opened (got ${q([was, is])})`);
    }
    /* ── T12, T13 ── */
    const rows = `[...document.querySelectorAll('#messages .message.assistant')]`, send = words => ev(`(() => { const box = document.getElementById('promptInput'); if (${q(words)}) { box.value = ${q(words)}; box.dispatchEvent(new Event('input', { bubbles: true })); } document.getElementById('sendBtn').click(); return true; })()`);
    const written = n => until(`${rows}.length === ${n} && [...${rows}.at(-1).querySelectorAll('.bubble')].at(-1)?.textContent.includes('Line 29') ? 1 : null`, 500), idle = () => until('window.state.streaming ? null : 1', 500);
    // Opens a step with everything around it; the names of the steps of a row, `!` behind what is open and in sight.
    const opens = (row, name, focus) => ev(`(() => { const card = [...${rows}[${row}].querySelectorAll('.tool-card')].find(n => n.querySelector('.tc-arg').textContent.includes(${q(name)})); for (let up = card.parentElement; up; up = up.parentElement) if (up.tagName === 'DETAILS') up.open = true; const head = card.querySelector('summary'); head.click(); if (${focus}) head.focus({ preventScroll: true }); return card.open; })()`);
    const names = row => ev(`[...${rows}[${row}].querySelectorAll('.tool-card')].filter(n => !n.closest('.subagent-card')).map(n => n.querySelector('.tc-arg').textContent.split(/[\\\\/]/).at(-1) + (n.open && n.checkVisibility() ? '!' : '')).join(' ')`), focused = () => ev(`document.activeElement.closest('.tool-card')?.querySelector('.tc-arg').textContent.split(/[\\\\/]/).at(-1) || ''`);
    const stops = async () => { await send(''); await until(`${rows}.at(-1).dataset.messageKey && !window.state.streaming ? 1 : null`); letGo(); await sleep(500); };
    for (const opened of [true, false]) {
      await fresh(); await send('three steps, at once'); await written(1); await idle(); await sleep(400);
      await opens(0, 'here.txt', false); await send('three steps, please'); await written(2); await sleep(300); if (opened) await opens(1, 'missing.txt', true); await stops();
      const got = [await names(0), await names(1), await focused()], want = ['here.txt! missing.txt here.txt', opened ? 'here.txt missing.txt! here.txt' : 'here.txt missing.txt here.txt', opened ? 'missing.txt' : ''];
      ok(q(got) === q(want), `T12 the second turn is stopped, ${opened ? 'a step was opened in each answer' : 'only the first answer had one open'} (got ${q(got)})`);
    }
    for (const name of ['0', '1', '2']) require('node:fs').writeFileSync(require('node:path').join(fx.work, `inner${name}.txt`), 'what is in it\n'.repeat(20));
    for (const name of ['missing.txt', 'inner0.txt']) {
      await fresh(); await send('helper, please'); await written(1); await until(`document.querySelector('#messages .bg-helpers') ? null : 1`); await sleep(400); const was = await opens(0, name, true); await stops();
      const got = [was, await names(0), await focused()], own = name === 'missing.txt'; ok(got[0] && /missing/.test(got[1]) && got[1].includes('!') === own && got[1].includes('missing.txt!') === own && got[2] === name, `T13 a helper in the turn, ${own ? 'a step before it' : 'one of its own steps'} was open (got ${q(got)})`);
    }
    await ev('window.__real = false');

    /* ── T5 ── */
    await ev(`import('/js/i18n.js').then(m => m.setLocale('en-US')).then(() => true)`); await fx.resize(390, 780); await begin(); await hear(...steps('src/a/very/long/path/that/does/not/fit/into/a/narrow/window.js', 'b'), uses('c'));
    const label = `document.querySelector('#messages .message.assistant:last-child .tool-group .tg-label').textContent`, wide = `(() => { const box = document.getElementById('messages'); return box.scrollWidth - box.clientWidth; })()`;
    ok(await ev(label) === 'Completed 2 tool calls' && await shape() === '(dd)r' && await ev(wide) <= 0, `T5a English, 390 px wide (got ${q([await ev(label), await shape(), await ev(wide)])})`);
    await hear(gets('c')); await over(); ok(await shape() === '[(ddd)]' && await ev(wide) <= 0, `T5b and at the end (got ${q([await shape(), await ev(wide)])})`);

    ok(fx.exceptions.length === 0, `T9 nothing failed in the page (${fx.exceptions.join(' | ')})`);
  } catch (error) { ok(false, 'T0 ' + (error && error.stack || error)); } finally { if (fx) await fx.close(); }
  runner.done({ exit: true });
})();
