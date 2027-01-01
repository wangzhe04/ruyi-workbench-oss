#!/usr/bin/env node
'use strict';
// A message that is put in while the real Claude Code works, and the program dies. Ruyi goes by what the program shows (05a claudePutIn), and that can change with its version: here the model is a
// fake endpoint in this process, so it is known what it was really given. Nothing is paid and nothing leaves the computer. Not in the suite, because it needs the program:
//   node dev-harness/claude-put-in-live.e2e.js [path of claude.exe ...]      without a path: the one that Ruyi finds
// The same with a program that plays it: unit/put-in-words.test.js.
for (const key of Object.keys(process.env)) if (/^(?:claude|anthropic)/i.test(key)) delete process.env[key];   // started out of Claude Code itself
require('./lib/self-isolate-home.js');
const fs = require('fs'), path = require('path'), cp = require('child_process');
const { createRunner } = require('./lib/harness'), { startEngines } = require('./lib/turn-end-fixture'), { startFakeAnthropic, messageEvents } = require('./lib/fake-anthropic-provider');
const t = createRunner('CLAUDE PUT IN LIVE'), { ok } = t, sleep = ms => new Promise(r => setTimeout(r, ms));
const UNREAD = '[用户插话,上一回合没有读到] PUTIN', MAYBE = '[用户插话,可能已经给过你一次,照它做过的就不要再做] PUTIN';

async function check(exe) {
  const version = cp.execFileSync(exe, ['--version'], { encoding: 'utf8' }).trim(), say = (good, text) => ok(good, version + ' ' + text);
  const started = [], spawn = cp.spawn; cp.spawn = (...args) => { const child = spawn(...args); started.push(child); return child; };   // also a step of a crew, whose program nobody hands out
  const kill = () => started.at(-1).kill(), failed = []; let plan = [], requests = [], id = '';
  // What the model is given, as text: how often a word stands in the last thing that was said to it is what counts.
  const text = req => req.messages.flatMap(m => (Array.isArray(m.content) ? m.content : [m.content])).map(part => (typeof part === 'string' ? part : part.text || '')).join('\n');
  const api = await startFakeAnthropic({ async handler(req) {
    if (!req.tools?.length) return messageEvents({ text: 'x' });
    requests.push(req); const step = plan.shift();
    try { return messageEvents(await (typeof step === 'function' ? step() : step || { text: 'done' })); } catch (error) { failed.push(error); return messageEvents({ text: 'broken' }); }
  } });
  const engines = await startEngines(['steerSessionCore', 'runClaudeSubAgentOnce', 'readConfig'], { config: { engineMode: 'interactive', claudePath: exe, modelsApiBase: api.url, modelsApiKey: 'sk-test-not-real', claudeAuthMode: 'x-api-key', model: 'claude-sonnet-5-6', autoResumeClaudeSessions: true },
    env: () => ({ DISABLE_AUTOUPDATER: '1', DISABLE_TELEMETRY: '1', DISABLE_ERROR_REPORTING: '1', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1' }) });
  const { app, root, work } = engines, note = path.join(work, 'note.txt'); fs.writeFileSync(note, 'note');
  const quick = { toolUses: [{ id: 'toolu_quick', name: 'Read', input: { file_path: note } }] }, slow = (name = 'slow') => ({ toolUses: [{ id: 'toolu_' + name, name: 'Bash', input: { command: 'sleep 6', description: 'd' } }] });
  const put = () => app.steerSessionCore({ sessionId: id, text: 'PUTIN' }).then(({ body }) => { if (!body?.ok) failed.push(Error('not put in: ' + JSON.stringify(body))); }), after = (ms, run) => { setTimeout(run, ms); };
  const turn = async (steps, session, message = 'MAIN') => { session ||= await engines.thread('claude'); id = session.id; plan = [...steps]; requests = []; const out = await engines.run('claude', { session, real: true, message }); return { ...out, given: requests.map(text) }; };
  const marks = out => JSON.stringify(out.session.messages.filter(m => m.steered).map(m => m.unheard ?? null));
  // want: what stands on the message afterwards. says: how the next turn says it.
  const dies = async (name, steps, want) => {
    const out = await turn(steps), next = await turn([{ text: 'ok' }], out.session, 'NEXT'), given = next.given[0];
    say(marks(out) === JSON.stringify([want]), `${name}: ${marks(out)}`);
    say(given.includes(UNREAD) === (want === true) && given.includes(MAYBE) === (want === 'maybe') && marks(next) === '[null]', `${name}, with the next message: ${/\[用户插话,[^\]]*\] PUTIN/.exec(given)?.[0] || 'not again'}`);
  };
  try {
    await dies('killed while it waits behind a command', [() => { after(1000, put); after(2600, kill); return slow(); }], true);
    await dies('killed before the model answers', [async () => { after(200, put); await sleep(2600); return quick; }, async () => { after(300, kill); await sleep(900); return { text: 'never' }; }], true);
    await dies('killed after it was read', [async () => { after(200, put); await sleep(2600); return quick; }, () => { after(1500, kill); return slow(); }], null);
    await dies('killed after it was read in a run of its own', [async () => { after(200, put); await sleep(2600); return { text: 'first' }; }, () => { after(1500, kill); return slow(); }], null);
    await dies('killed after a request of nearly the same moment', [async () => { after(200, put); await sleep(260); return quick; }, () => { after(1200, kill); return slow(); }], 'maybe');
    await dies('it is well', [async () => { after(200, put); await sleep(300); return { text: 'first' }; }, { text: 'second' }], null);

    // Its conversation is gone, so the first program ends before it begins: the message goes to the one that is started again.
    const first = await turn([{ text: 'hello' }]), native = []; (function look(dir) { for (const row of fs.readdirSync(dir, { withFileTypes: true })) { const at = path.join(dir, row.name); if (row.isDirectory()) look(at); else if (row.name === first.session.claudeSessionId + '.jsonl') native.push(at); } })(path.join(root, 'home'));
    for (const file of native) fs.rmSync(file);
    const count = started.length, soon = (async () => { for (let i = 0; i < 4000 && !app.activeChildren.get(first.id)?.putIn; i++) await sleep(2); await put(); })(), out = await turn([async () => { await sleep(2500); return { text: 'one' }; }, { text: 'two' }], first.session, 'SECOND'); await soon;
    say(native.length === 1 && out.events.some(event => event.type === 'resume_recovery') && started.length - count === 2, 'its conversation is gone: started again');
    say(out.result.ok && out.given.at(-1).split('[用户插话] PUTIN').length === 2 && marks(out) === '[null]', 'the second program got the message once: ' + out.given.map(said => said.split('PUTIN').length - 1) + ' ' + marks(out));

    // A step of a crew, killed before its model said a word.
    const queue = [], events = []; delete process.env.WCW_FAKE_CLAUDE; requests = []; plan = [async () => { queue.push('PUTIN'); await sleep(1200); kill(); await sleep(500); return { text: 'never' }; }, async () => { await sleep(900); return { text: 'one' }; }, { text: 'two' }];
    const step = await app.runClaudeSubAgentOnce({ config: await app.readConfig(), parentSession: await app.loadSession(first.id), task: 'HELPER', toolTier: 'read', onEvent: event => events.push(event), subagentId: 'sub_live', permModeOverride: 'bypass', cwd: work, getSteer: () => queue.splice(0) });
    say(step.ok && text(requests.at(-1)).split('[编排者插话] PUTIN').length === 2 && events.filter(event => event.type === 'subagent_steered').length === 1 && !events.some(event => event.type === 'subagent_steer_unread'), 'a step of a crew: the next program got it once: ' + requests.map(req => text(req).split('PUTIN').length - 1));
    say(!failed.length, 'the script of the model ran through ' + failed.map(error => error.stack).join());
  } finally { cp.spawn = spawn; await engines.close().catch(() => {}); await api.close(); }
}
(async () => {
  let list = process.argv.slice(2);
  // In a process of its own: server.js must not be here twice (lib/server-internals.js).
  if (!list.length) { const found = cp.execFileSync(process.execPath, ['-p', `require(${JSON.stringify(path.join(__dirname, '../ruyi-workbench/app/server.js'))}).resolveClaudeLauncher('claude.cmd')`], { encoding: 'utf8' }).trim(); list = path.isAbsolute(found) && fs.existsSync(found) ? [found] : []; }
  if (!list.length || process.platform !== 'win32') return console.log('SKIP no Claude Code here (or no Windows)');
  if (list.length > 1) { for (const exe of list) ok(cp.spawnSync(process.execPath, [__filename, exe], { stdio: 'inherit' }).status === 0, 'all of it with ' + path.basename(path.dirname(path.dirname(exe)))); return t.done({ exit: true }); }
  await check(list[0]).catch(error => t.fail('fatal: ' + (error && error.stack || error)));
  t.done({ exit: true });
})();
