'use strict';
// Child process of ../turn-differential.js: plays scripts (turn-scripts.js) on ONE version of server.js and writes down all that can
// be seen of each turn, one JSON line for each case. One process for each version, because server.js keeps state in the process.
//   node turn-recorder.js <job.json>      job: { server, root, port, seeds, salt, out, coverage }
// Clock and random numbers are fixed, so that only the version differs. The clock goes on by one second with each request and not
// with each question for the time: a changed version may ask more or less often. `salt` changes all ids and keys (never the script):
// the comparison has to stand that, because a changed version may also draw them in another number.
// What would come from this computer and at any time is fixed as well: which programs it has, whether the network is there, the key store of
// Windows (a PowerShell that may take too long), and the note of the engine used last, which is written beside the turn. Nothing beats by itself:
// signs of life and watchdogs come once an hour, because on a busy computer they would show up here and there. No command-line engine is looked for.
const fs = require('node:fs'), path = require('node:path'), http = require('node:http'), crypto = require('node:crypto');
const { AsyncLocalStorage } = require('node:async_hooks');
const { drawTurn, dice, MAIN, themeOf } = require('./turn-scripts');
const { releaseEnvironment } = require('./release-checks');

const RED = 'iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAIAAAAmkwkpAAAAEElEQVR4nGP4z8AARwzEcQCukw/x0F8jngAAAABJRU5ErkJggg==';   // a small red picture
const START = Date.UTC(2027, 2, 3, 2, 0, 0);
const NAMES = ['createSession', 'loadSession', 'runSessionTurn', 'activeChildren', 'turnSettlers', 'turnOutcomePending', 'requestSessionExecutionStop', 'sessionExecutionSnapshot', 'AgentLoopHooks',
  'ensureStewardSession', 'readConfig', 'saveMemory', 'normalizeGrant', 'autonomyGrants', 'normalizeMission', 'decideIntervention', 'normalizeQuestionAnswer', 'pendingQuestions',
  'sessionPermissionModeOverrides', 'settlePromptsAfterModeChange', 'activeAgentRuns', 'flushWorkbenchLogs', 'acquireToolResourceLease', 'releaseResourceLease', 'resourceLeases', 'inferToolResources', 'buildBridgedCatalog', 'mcpClients'];
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const texts = (...names) => ({ type: 'object', properties: Object.fromEntries(names.map(name => [name, { type: 'string' }])), required: names });
const LAB = [['look_up', 'Look up a word.', texts('word')], ['write_file', 'Write a text file.', texts('path', 'content')], ['run_command', 'Run a command.', texts('command')], ['ask_user', 'Ask the user about something.', texts('about')]].map(([name, description, inputSchema]) => ({ name, description, inputSchema }));

// ----- one answer of the provider in the three protocols: { type, lines } for a stream, or one JSON body -------------------------
const usageOf = (wire, u) => !u ? undefined : wire === 'chat' ? { prompt_tokens: u.input, completion_tokens: u.output, ...(u.cached ? { prompt_tokens_details: { cached_tokens: u.cached } } : {}) }
  : wire === 'responses' ? { input_tokens: u.input, output_tokens: u.output, ...(u.cached ? { input_tokens_details: { cached_tokens: u.cached } } : {}) }
    : { input_tokens: u.input - (u.cached || 0), cache_read_input_tokens: u.cached || 0, cache_creation_input_tokens: 0, output_tokens: u.output };
const argsObject = text => { try { return JSON.parse(text); } catch { return {}; } };
function streamed(wire, r) {
  const calls = r.calls || [], usage = usageOf(wire, r.usage), rows = [];
  if (wire === 'chat') {
    const row = (delta, finish = null) => rows.push({ id: 'x', choices: [{ index: 0, delta, finish_reason: finish }] });
    if (r.thinking) row({ reasoning_content: r.thinking });
    if (r.text) row({ role: 'assistant', content: r.text });
    if (r.cut) return { rows };
    if (calls.length) row({ tool_calls: calls.map((c, i) => ({ index: c.index ?? i, ...(c.id ? { id: c.id } : {}), type: 'function', function: { name: c.name, arguments: c.args } })) });
    row({}, r.finish || (calls.length ? 'tool_calls' : 'stop'));
    if (usage) rows.push({ id: 'x', choices: [], usage });
    return { rows: [...rows, '[DONE]'] };
  }
  if (wire === 'responses') {
    rows.push({ type: 'response.created', response: { id: 'resp_1', status: 'in_progress' } });
    if (r.thinking) rows.push({ type: 'response.output_item.added', item: { type: 'reasoning', id: 'rs_1' } }, { type: 'response.reasoning_text.delta', item_id: 'rs_1', delta: r.thinking });
    if (r.text) rows.push({ type: 'response.output_item.added', item: { type: 'message', id: 'msg_1', role: 'assistant' } }, { type: 'response.output_text.delta', item_id: 'msg_1', delta: r.text });
    if (r.cut) return { rows };
    calls.forEach((c, i) => rows.push({ type: 'response.output_item.added', item: { type: 'function_call', id: 'fc_' + i, ...(c.id ? { call_id: c.id } : {}), name: c.name, arguments: '' } }, { type: 'response.function_call_arguments.delta', item_id: 'fc_' + i, delta: c.args }));
    const incomplete = r.finish === 'length' ? 'max_output_tokens' : r.finish === 'content_filter' ? 'content_filter' : '';
    rows.push({ type: incomplete ? 'response.incomplete' : 'response.completed', response: { id: 'resp_1', status: incomplete ? 'incomplete' : 'completed', ...(incomplete ? { incomplete_details: { reason: incomplete } } : {}), ...(usage ? { usage } : {}) } });
    return { rows };
  }
  let index = 0;
  const block = (start, deltas) => { rows.push({ type: 'content_block_start', index, content_block: start }, ...deltas.map(delta => ({ type: 'content_block_delta', index, delta }))); if (!r.cut) rows.push({ type: 'content_block_stop', index }); index++; };
  rows.push({ type: 'message_start', message: { id: 'msg_x', type: 'message', role: 'assistant', model: 'fake-model', content: [], stop_reason: null, usage: { ...(usage || { input_tokens: 0 }), output_tokens: 0 } } });
  if (r.thinking) block({ type: 'thinking', thinking: '', signature: '' }, [{ type: 'thinking_delta', thinking: r.thinking }, { type: 'signature_delta', signature: 'SIG' }]);
  if (r.text) block({ type: 'text', text: '' }, [{ type: 'text_delta', text: r.text }]);
  if (r.cut) return { rows };
  for (const c of calls) block({ type: 'tool_use', id: c.id || '', name: c.name, input: {} }, [{ type: 'input_json_delta', partial_json: c.args }]);
  rows.push({ type: 'message_delta', delta: { stop_reason: r.finish === 'length' ? 'max_tokens' : r.finish === 'content_filter' ? 'refusal' : calls.length ? 'tool_use' : 'end_turn', stop_sequence: null }, ...(usage ? { usage: { output_tokens: r.usage.output } } : {}) }, { type: 'message_stop' });
  return { rows };
}
function inOnePiece(wire, r) {
  const calls = r.calls || [], usage = usageOf(wire, r.usage);
  if (wire === 'chat') return { id: 'x', object: 'chat.completion', choices: [{ index: 0, message: { role: 'assistant', content: r.text || null, ...(calls.length ? { tool_calls: calls.map((c, i) => ({ index: c.index ?? i, ...(c.id ? { id: c.id } : {}), type: 'function', function: { name: c.name, arguments: c.args } })) } : {}) }, finish_reason: r.finish || (calls.length ? 'tool_calls' : 'stop') }], ...(usage ? { usage } : {}) };
  if (wire === 'responses') return { id: 'resp_1', object: 'response', status: 'completed', output: [...(r.text ? [{ type: 'message', id: 'msg_1', role: 'assistant', content: [{ type: 'output_text', text: r.text }] }] : []), ...calls.map((c, i) => ({ type: 'function_call', id: 'fc_' + i, ...(c.id ? { call_id: c.id } : {}), name: c.name, arguments: c.args }))], ...(usage ? { usage } : {}) };
  return { id: 'msg_x', type: 'message', role: 'assistant', model: 'fake-model', content: [...(r.text ? [{ type: 'text', text: r.text }] : []), ...calls.map(c => ({ type: 'tool_use', id: c.id || '', name: c.name, input: argsObject(c.args) }))], stop_reason: calls.length ? 'tool_use' : 'end_turn', usage: usage || { input_tokens: 0, output_tokens: 0 } };
}

// The key store: a cipher with a key that lies here, in place of the one of Windows. Nothing real is ever in it.
const keyStore = {
  supported: () => true, helperMayStillRun: () => false,
  async run(op, value, domain) {
    const key = crypto.createHash('sha256').update('SYNTHETIC KEY STORE').digest(), how = 'aes-256-gcm';
    if (op === 'protect') { const nonce = crypto.randomBytes(12), c = crypto.createCipheriv(how, key, nonce); c.setAAD(domain); return Buffer.concat([nonce, c.update(value), c.final(), c.getAuthTag()]); }
    const c = crypto.createDecipheriv(how, key, value.subarray(0, 12)); c.setAAD(domain); c.setAuthTag(value.subarray(-16)); return Buffer.concat([c.update(value.subarray(12, -16)), c.final()]);
  },
};

// ----- the fixed world ------------------------------------------------------------------------------------------------------------
const clock = { now: START };
let random = dice(1), chance = dice(1);
function fixTheWorld() {
  const Real = Date;
  global.Date = class Date extends Real { constructor(...a) { if (a.length) super(...a); else super(clock.now); } static now() { return clock.now; } };
  Math.random = () => chance.upTo(2 ** 30) / 2 ** 30;   // how long a retry waits; no id comes from here
  const every = global.setInterval;
  global.setInterval = (work, ms, ...a) => every(work, Math.max(ms, 3600000), ...a);
  // Every byte is a letter and a digit in hex (a0 to f9). The estimates count a jumble of letters by what is in it, and with helpers in the background the
  // turn does not always get the same ids: so each id has to count the same.
  const bytes = n => { const out = Buffer.alloc(n); for (let i = 0; i < n; i++) out[i] = (10 + random.upTo(6)) * 16 + random.upTo(10); return out; }, realBytes = crypto.randomBytes;
  crypto.randomBytes = (n, done) => done ? realBytes(n, done) : bytes(n);
  crypto.randomUUID = () => bytes(16).toString('hex').replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');
}

async function main(job) {
  const data = path.join(job.root, 'data'), work = path.join(job.root, 'work');
  for (const dir of [data, work, path.join(data, 'skills', 'diff-skill')]) fs.mkdirSync(dir, { recursive: true });
  for (const key of Object.keys(process.env)) if (/^(?:WCW|RUYI|ANTHROPIC|OPENAI)_/i.test(key)) delete process.env[key];
  Object.assign(process.env, releaseEnvironment(path.join(job.root, 'home'), data), { TZ: 'UTC', LANG: 'en_US.UTF-8' });
  fs.writeFileSync(path.join(data, 'skills', 'diff-skill', 'SKILL.md'), '---\nname: diff-skill\ndescription: A skill for the comparison of two versions.\n---\n\nCount to three.\n');
  fixTheWorld();
  let inspector = null;
  if (job.coverage) { inspector = new (require('node:inspector').Session)(); inspector.connect(); inspector.post('Profiler.enable'); inspector.post('Profiler.startPreciseCoverage', { callCount: true, detailed: true }); }

  let the = null;                                              // the case that runs
  // What a case has begun may go on after it, a helper that tries again, say. It belongs to that case and not to the one that runs now.
  const begunIn = new AsyncLocalStorage(), leftBehind = () => ![undefined, the].includes(begunIn.getStore());
  const text = value => { try { return JSON.stringify(value === undefined ? null : value, (k, v) => typeof v === 'function' ? undefined : k === 'changeSeq' ? 'counted' : v); } catch (error) { return '"cannot be written: ' + error.message + '"'; } };
  // One row of the record. `lane`: what happens beside the turn is compared by itself.
  const note = (kind, value, lane = 'main') => { if (the && !leftBehind()) the.rows.push({ kind, lane, text: typeof value === 'string' ? value : text(value) }); };
  const fire = (on, event) => {
    if (leftBehind()) return;
    const n = the.seen[on] = (the.seen[on] || 0) + 1;
    for (const act of the.drawn.acts) if (act.on === on && act.n === n && the.turn === 0) { note('act', act.do); doing[act.do](act, event); }
  };
  // What nobody caught. In the workbench it ends in its error log.
  process.on('unhandledRejection', error => note('nobody caught', { message: error?.message || String(error) }, 'nobody'));
  const taken = () => [...app.resourceLeases.values()].filter(lease => String(lease.group).startsWith(`turn:${the.id}:`)).length;   // folders that calls of this thread hold
  const live = () => app.activeChildren.get(the.id), runsOf = id => [...app.activeAgentRuns.values()].some(r => r.run.sessionId === id);
  const doing = {
    stop: () => app.requestSessionExecutionStop(the.id, app.sessionExecutionSnapshot(the.id), 'stopped'),
    // As /api/steer does it: the words go into the queue, and a tool that can be interrupted hears of them.
    steer: act => { const reg = live(); if (!reg) return; reg.steerQueue.push({ text: 'One more thing: ' + act.mode + '.', mode: act.mode }); if (act.mode === 'interrupt') reg.interruptToolWait?.(); },
    'free the folder': () => app.releaseResourceLease(the.folderHeld),
    mode: act => { app.sessionPermissionModeOverrides.set(the.id, act.mode); app.settlePromptsAfterModeChange(the.id); },
    'refuse a save': () => { the.refuseNext = true; },
    'skills off': () => { const reg = live(); if (reg) reg.session.skills = []; },
    'memories off': () => { if (live()) app.__eval('threadMemoryStored').set(the.id, { memories: [], memoriesExplicit: true, memoryExclusions: [] }); },   // as its one writer leaves it (02 saveSession)
    'memory changes': () => fs.appendFileSync(the.memory.file, '\nIt changed.\n'),
    'commands off': () => fs.writeFileSync(configFile, JSON.stringify({ ...the.config, allowCommandTools: false })),
    'the connector is gone': () => { the.lab.dead = true; },
  };

  // ----- the provider -----
  const fake = http.createServer((req, res) => {
    let raw = '';
    req.setEncoding('utf8'); req.on('data', part => { raw += part; });
    req.on('end', async () => {
      const wire = the?.drawn.wire;
      const json = (status, body, headers) => { res.writeHead(status, { 'content-type': 'application/json', ...headers }); res.end(JSON.stringify(body)); };
      if (req.method !== 'POST' || !the) return json(200, { object: 'list', data: [{ id: 'fake-model', object: 'model' }] });
      if (!req.url.startsWith(`/s${the.seed}/`)) return json(400, { error: { message: 'that case is over' } });
      if (!the.drawn.loose) clock.now += 1000;   // with helpers in the background nobody knows whose request comes first
      const { date, connection, 'keep-alive': alive, ...headers } = req.headers, streams = argsObject(raw).stream === true;
      const helper = /\[helper (\w+)\]/.exec(raw)?.[1], lane = !streams ? 'side' : raw.includes(MAIN) || !helper ? 'main' : 'helper ' + helper;
      note('request', { method: req.method, url: req.url, headers }, lane); note('body', raw, lane);
      let reply;
      if (lane === 'side') reply = { ...(the.drawn.side[Math.min(the.side++, the.drawn.side.length - 1)]), whole: true };
      else if (lane !== 'main') { the.helpers[helper] = (the.helpers[helper] || 0) + 1; if (helper === 'silent') return void res.on('close', () => {}); reply = helper === 'broken' ? { status: 400, json: { error: { message: 'no such thing' } } } : the.helpers[helper] === 1 ? { calls: [helper === 'writer' ? { id: 'r1', name: 'file_write', args: JSON.stringify({ path: path.join(the.at, 'by-writer.txt'), content: 'from the helper' }) } : { id: 'r1', name: 'file_read', args: JSON.stringify({ path: path.join(the.at, 'f1.txt') }) }] } : { text: 'Helper ' + helper + ' is done.', usage: { input: 50, output: 5 } }; }
      else if (the.drawn.down && req.url.includes(the.drawn.down)) reply = { status: the.drawn.downStatus, json: { error: { message: 'down' } } };
      else reply = the.steps.shift() || { text: 'Done. Here is the short answer to the question.', usage: { input: 1000, output: 11 } };
      if (reply.after) for (let i = 0; i < 2000 && the && ((the.helpers[reply.after.helper] || 0) < (reply.after.asked || 1) || reply.after.over && runsOf(the.id)); i++) await sleep(5);
      if (reply.calls) reply = { ...reply, calls: reply.calls.map(c => ({ ...c, args: c.args.replaceAll('THE_RUN', the.run || 'run_none').replaceAll('THE_OTHER', the.other || 'sess_none') })) };
      if (reply.status) return json(reply.status, reply.json, reply.headers);
      if (reply.html) { res.writeHead(200, { 'content-type': 'text/html' }); return res.end('<html><body>Sign in</body></html>'); }
      if (reply.cut === 'before') return req.socket.destroy();
      if (reply.whole) return json(200, inOnePiece(wire, reply));
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' });
      const before = the.seen.assistant_delta || 0;
      for (const row of streamed(wire, reply).rows) res.write((wire === 'anthropic' ? 'event: ' + row.type + '\n' : '') + 'data: ' + (typeof row === 'string' ? row : JSON.stringify(row)) + '\n\n');
      if (reply.cut !== 'after') return res.end();
      for (let i = 0; i < 400 && (the?.seen.assistant_delta || 0) === before; i++) await sleep(5);   // the word has to arrive before the line breaks
      req.socket.destroy();
    });
  });
  await new Promise((resolve, reject) => { fake.once('error', reject); fake.listen(job.port, '127.0.0.1', resolve); });

  // ----- the version, and the places where one can look -----
  const configFile = path.join(data, 'config.json');
  const base = { defaultWorkspace: work, includeWorkbenchMcp: false, autoImportClaudeCodeMcp: false, autoImportMcpServers: false, importAgentInstructions: false, desktopMcp: { enabled: false, autodetect: false }, externalMcpServers: [], killPortOnStart: false,
    stewardEnabledV1: true, schedulerEnabledV1: false, agentAutoWake: false, missionAutoContinue: false, memoryAutoProposeEnabled: false, semanticRetrievalV1: false, privacyModeV1: 'off', credentialEncryptionV1: false, engineMode: 'legacy', stewardGlobalMaxTurnsPerHour: 2000 };
  fs.writeFileSync(configFile, JSON.stringify(base));
  const source = fs.readFileSync(job.server, 'utf8');
  // Reads that run at the same time seal their references in any order. So the nonce comes from the text and not from the row of random numbers:
  // the length of a sealed text counts in the estimates, letter by letter.
  const fixed = [['protector: LocalSecretCrypto,', 'protector: globalThis.__turnKeyStore,'],
    ["const nonce = cryptoApi.randomBytes(12), cipher = cryptoApi.createCipheriv('aes-256-gcm', key, nonce);", "const nonce = globalThis.__turnNonce(aad, privacyText), cipher = cryptoApi.createCipheriv('aes-256-gcm', key, nonce);"]];
  for (const [find] of fixed) if (!source.includes(find)) throw new Error('this place has moved, follow it: ' + find);
  global.__turnKeyStore = keyStore;
  global.__turnNonce = (aad, said) => crypto.createHash('sha256').update(job.salt + ' ').update(aad).update(said).digest().subarray(0, 12);
  const ran = fixed.reduce((now, [find, put]) => now.replaceAll(find, put), source), app = require('./server-internals').loadServerInternals(NAMES, { withEval: true, transform: () => ran });
  global.__turnRecorder = {
    log(record) { note('log', record, 'log'); if (the && record?.sessionId === the.id) fire('log ' + record.kind); },
    patience: () => the?.drawn.patience,
    usage: entry => note('usage', entry, entry.kind === 'subagent' ? 'agents' : 'main'),
    changed: what => note('task change', what, /^(?:budget$|intervention_)/.test(what?.type) ? 'task ' + what.type : 'main'), wait: ms => note('wait', { ms }), lastRoute: route => note('engine used last', route),
    // The whole conversation at the moment of the save. A row that this place already had is not written again.
    save(session, options) {
      if (!the) return;
      const { executionOwner, ...how } = options || {}, { messages, providerHistory, ...head } = session, changed = {}, lane = /^agent_/.test(how.writer) ? 'agents' : 'main';   // the runtime of the helpers saves beside the turn
      for (const [name, list] of Object.entries({ messages, providerHistory })) {
        const old = the.saved[lane + session.id + name] || [], rows = (Array.isArray(list) ? list : []).map(text);
        the.saved[lane + session.id + name] = rows; changed[name] = { length: rows.length, rows: Object.fromEntries(rows.map((row, i) => [i, row]).filter(([i, row]) => old[i] !== row).map(([i, row]) => [i, JSON.parse(row)])) };
      }
      const refuse = session.id === the.id && (++the.saves === the.drawn.turns[the.turn]?.refuseSave || the.refuseNext === true);
      if (refuse) the.refuseNext = false;
      note('save', { how, refused: refuse || undefined, head, ...changed }, lane);
      if (refuse) throw Object.assign(new Error('EBUSY: the script refuses this save'), { code: 'EBUSY' });
    },
    // From the last look at skills and memories to the finished request there must be no await: in one breath.
    looked() { if (!the) return; const breath = the.breath = { open: true }; queueMicrotask(() => { breath.open = false; }); },
    built(body) { if (the && the.drawn.kind !== 'steward' && text(body).includes(MAIN)) note('built', { inOneBreath: the.breath?.open === true }); },
    // hang.txt: a tool that comes back only after the turn. 'wait for a signal': a command that runs until somebody interrupts it.
    async instead(name, args, ctx) {
      if (!the) return;
      if (String(args?.path || '').endsWith('hang.txt')) { fire('hang'); await the.over; return; }
      if (!/^wait for (?:a signal|the budget)$/.test(args?.command || '')) return;
      const said = { ok: false, code: 1, stdout: 'I wait.', stderr: '' };
      if (args.command === 'wait for the budget') return { ...said, budgetKilled: true };
      await new Promise(resolve => { if (ctx.signal.aborted) return resolve(); ctx.signal.addEventListener('abort', resolve, { once: true }); setImmediate(() => fire('command waits')); });
      return said;
    },
    // The connector 'lab', without a program of its own.
    lab() { return the?.drawn.connector ? app.buildBridgedCatalog([{ id: 'lab' }], [{ entry: { id: 'lab' }, list: LAB }]) : null; },
    begins() { const mine = the; if (mine) mine.running++; return () => { if (mine) mine.running--; }; },
  };
  const wrap = (name, before, isAsync = false) => app.__eval(`{ const real = ${name}; ${name} = ${isAsync ? 'async ' : ''}function (...a) { ${before}; return real.apply(this, a); }; }`);
  wrap('logEvent', '__turnRecorder.log(a[0])');
  wrap('appendUsageLedger', '__turnRecorder.usage(a[0])');
  wrap('saveSession', '__turnRecorder.save(a[0], a[1])', true);
  wrap('memorySelectionSignature', '__turnRecorder.looked()');
  wrap('applyProviderReasoningEffort', '__turnRecorder.built(a[0])');
  app.__eval('{ const real = toolCall; toolCall = async (...a) => { const ended = __turnRecorder.begins(); try { return await __turnRecorder.instead(...a) || await real(...a); } finally { ended(); } }; }');
  app.__eval('{ const real = collectBridgedToolsForTurn; collectBridgedToolsForTurn = async config => __turnRecorder.lab() || real(config); }');
  const openLab = () => ({ id: 'lab', command: 'lab', args: [], tools: LAB, dead: false, kill() { this.dead = true; }, async callTool(name, args, ms, { ask } = {}) {
    note('connector', { name, args, mayAsk: Boolean(ask), taken: taken() });
    if (name === 'write_file') fs.writeFileSync(args.path, args.content);
    if (name !== 'ask_user') return { ok: true, name, args };
    if (!ask) return { ok: false, error: 'nobody is here to be asked' };
    const said = await ask({ k: { method: 'elicitation/create', params: { message: 'Which colour?', requestedSchema: { type: 'object', properties: { colour: { type: 'string', enum: ['red', 'blue'] } }, required: ['colour'] } } } }, () => {});
    note('connector', { heard: said, taken: taken() });
    return { ok: true, heard: Object.keys(said) };
  } });
  // Each change of a task is told by itself, and its running number is left out of the rest (`text`): the row for the usage book and the one for a question
  // to the user are written beside the turn and raise it at any time.
  wrap('bumpMissionChangeSeq', '__turnRecorder.changed(a[1])');
  app.__eval('{ const real = abortableDelay; abortableDelay = (ms, signal) => { __turnRecorder.wait(ms); return real(1, signal); }; }');   // how long it would wait, without the waiting
  app.__eval('{ const real = promptWaitMs; promptWaitMs = (...a) => __turnRecorder.patience() || real(...a); }');
  app.__eval(`{ const desktop = { present: false, toolCount: 0, optional: { ocr: false, uia: false, cv2: false, playwright: false } }, here = { binaries: { git: true, rg: false, rgSource: null, rgShell: '' }, gitCli: true };
    const fixed = config => { const { provisional, ...caps } = provisionalCapabilities(config, { network: true, desktop }, here); return caps; };
    getCapabilities = async config => fixed(config || await readConfig()); capabilitiesForTurn = async config => fixed(config); capabilitiesForSessionTurn = async (id, config) => fixed(config);
    detectClaudePath = () => ''; if (typeof detectKimiPath === 'function') detectKimiPath = () => '';   // only an older version has it
    rememberLastUsedEngineRoute = async route => { __turnRecorder.lastRoute(route); }; }`);
  const hooks = {};
  for (const phase of ['onTurnStart', 'beforeModelCall', 'preToolCall', 'postToolCall', 'onTurnEnd', 'onError']) hooks[phase] = ctx => {
    if (!the) return;
    note('hook', { phase, historyRows: live()?.session.providerHistory.length, ctx }); if (ctx.sessionId === the.id) fire('hook:' + phase);
  };
  app.AgentLoopHooks.registerAgentLoopHook({ id: 'turn-recorder', timeoutMs: 2000, ...hooks });

  // What the user answers. The question has to be in its register first, so not in the event itself.
  async function answer(kind, event, onEvent) {
    const list = the.drawn.answers, said = list[Math.min(the.asked++, list.length - 1)], id = event.requestId || event.planId || event.questionId;
    if (said === 'nothing') return;
    let payload;
    if (kind === 'permission') payload = said === 'deny' ? { action: 'deny', message: 'not this one' } : { action: 'allow', ...(said === 'change' ? { updatedInput: { ...event.input, content: 'changed by the user' } } : {}) };
    else if (kind === 'plan') payload = { action: said === 'reject' ? 'reject' : 'approve', feedback: said === 'approve' ? '' : 'Mind the first step.' };
    else { const q = event.questions[0], option = q.options[typeof said === 'number' ? said : 0]; payload = { action: 'answer', normalizedAnswer: app.normalizeQuestionAnswer({ answers: [{ questionId: q.id, selectedOptionIds: [option.id] }] }, event.questions) }; }
    const done = await app.decideIntervention({ missionId: the.id, interventionId: id, payload, source: 'legacy_' + kind, fromWindow: true, contractRequest: false });
    note('answered', { kind, said, status: done?.status }, 'answers');
  }
  const asks = { permission_request: 'permission', permission_paused: 'permission', plan: 'plan', ask_user: 'question' };
  const beside = event => /^(?:agent|subagent|workflow)/.test(event.type) || event.subagentId || event.runId;

  const tree = dir => fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => e.isDirectory() ? tree(path.join(dir, e.name)) : [path.join(dir, e.name)]);
  // The first sealed reference makes a number for this data folder, and all later ones show it. So it is made before the first case, or a case
  // would depend on whether another one before it had sealed something.
  random = dice(job.salt); await app.__eval('observationSealRawRef')('sess_0000000000000000', 'history:1:0000000000000000:0:0000000000000000');
  const out = fs.openSync(job.out, 'w');
  for (const seed of job.seeds) {
    const at = path.join(work, 's' + String(seed).padStart(5, '0')); fs.mkdirSync(at);
    for (let i = 0; i < 6; i++) fs.writeFileSync(path.join(at, `f${i}.txt`), `content ${i}\nsecond line of ${i}\n`);
    for (let i = 0; i < 3; i++) fs.writeFileSync(path.join(at, `big${i}.txt`), Array.from({ length: 700 }, (_, n) => `file ${i}, line ${n}: the quick brown fox jumps over the lazy dog`).join('\n'));
    fs.writeFileSync(path.join(at, 'secret.txt'), 'Write to kim.lee@example.com\n');
    if (themeOf(seed) === 'a picture') fs.writeFileSync(path.join(at, 'red.png'), Buffer.from(RED, 'base64'));
    for (const file of tree(at)) fs.utimesSync(file, START / 1000 - 3600, START / 1000 - 3600);
    const drawn = drawTurn(seed, at);
    clock.now = START + seed * 3600000; random = dice(seed * 31 + job.salt * 1e6); chance = dice(seed);
    if (drawn.windowsOnly && process.platform !== 'win32') { fs.writeSync(out, JSON.stringify({ seed, rows: [] }) + '\n'); continue; }
    const suffix = drawn.wire === 'anthropic' ? '' : '/v1', url = where => `http://127.0.0.1:${job.port}/s${seed}/${where}${suffix}`;
    const model = drawn.wire === 'anthropic' ? 'claude-sonnet-4-6' : 'fake-model';   // a Claude model gets the prompt in layers for its cache
    const provider = { id: 'fake' + seed, label: 'Fake', type: 'openai-compat', apiStyle: drawn.wire, baseUrl: url('a'), ...(drawn.provider.second ? { extraBaseUrls: [url('b')] } : {}), apiKey: 'NOT-A-REAL-KEY', model, models: [model], enabled: true, pricing: { inputPerM: 1, outputPerM: 2, currency: 'USD' }, ...drawn.provider };
    delete provider.second;
    const config = { ...base, defaultWorkspace: at, ...(drawn.connector ? { bridgedToolTiers: { look_up: 'read', write_file: 'edit' } } : {}), ...drawn.config, providers: [provider], activeProvider: provider.id, stewardProviderId: provider.id, stewardModel: model };
    fs.writeFileSync(configFile, JSON.stringify(config));
    the = { seed, drawn, at, config, rows: [], seen: {}, saved: {}, helpers: {}, steps: [], side: 0, asked: 0, saves: -1e9, turn: -1, id: '', running: 0 }; begunIn.enterWith(the);
    let release; the.over = new Promise(resolve => { release = resolve; });
    if (drawn.connector) app.mcpClients.set('lab', the.lab = openLab());
    try {
      let session;
      // The list of threads may have been read while the last turn was being written down. Later it finds that out by the clock, which stands still here.
      if (drawn.kind === 'steward') app.__eval("markPretenderIndexDirty('')");
      if (drawn.kind === 'steward') { const ready = await app.ensureStewardSession(await app.readConfig()); if (!ready.ok) throw new Error('no steward: ' + text(ready)); session = ready.session; }
      else session = await app.createSession({ cwd: at, title: 'Case', engineRoute: { engine: 'openai', providerId: provider.id, model } });
      the.id = session.id;
      if (drawn.other) the.other = (await app.createSession({ cwd: at, title: 'Other', engineRoute: { engine: 'openai', providerId: provider.id, model } })).id;
      // In line for the folder instead of asking again and again until some seconds are over: the clock stands still.
      if (drawn.folderHeld) process.env.WCW_TOOL_RESOURCE_POLICY = 'wait'; else delete process.env.WCW_TOOL_RESOURCE_POLICY;
      if (drawn.folderHeld) the.folderHeld = await app.acquireToolResourceLease('another', app.inferToolResources('file_write', { path: path.join(at, 'new1.txt') }, null, at, 'edit', config));
      if (drawn.memory) { the.memory = (await app.saveMemory({ name: 'Colours', description: 'colours of the files', body: 'The files are blue.', scope: 'project', core: true, coreSummary: 'Files are blue.' }, at)).memory; }
      if (drawn.skills || drawn.mission || drawn.brief || drawn.openedBy === 'steward' && drawn.kind !== 'steward') {
        const fresh = await app.loadSession(session.id);
        if (drawn.skills) fresh.skills = drawn.skills.map(id => ({ id, source: 'user' }));
        if (drawn.openedBy === 'steward' && drawn.kind !== 'steward') fresh.createdBy = 'steward';
        if (drawn.brief) fresh.brief = drawn.brief;
        if (drawn.mission) { fresh.kind = 'mission'; fresh.mission = app.normalizeMission({ goal: 'Read the files', milestones: [{ id: 'm1', title: 'First' }, { id: 'm2', title: 'Second' }], ...drawn.mission }, null); }
        await app.__eval('saveSession')(fresh);
      }
      if (drawn.grant) { const made = app.normalizeGrant({ tool: drawn.grant.tool, maxUses: drawn.grant.uses, scope: 'session' }, await app.loadSession(session.id), config, Date.now()); if (!made.ok) throw new Error('no grant: ' + made.error); app.autonomyGrants.set(session.id, [made.grant]); }
      for (const [n, turn] of drawn.turns.entries()) {
        the.turn = n; the.saves = 0; the.steps = turn.steps.slice(); the.seen = {};
        note('turn', { n });
        const chosen = turn.model === 'first' ? model : turn.model;
        if (chosen) fs.writeFileSync(configFile, JSON.stringify({ ...config, providers: [{ ...provider, model: chosen }] }));
        const onEvent = event => {
          if (!the || leftBehind()) return;
          note('event', event, beside(event) ? 'agents' : 'main'); the.run = event.type === 'tool_result' && event.content?.runId || the.run; fire(event.type, event);
          if (event.type === 'agent_resource') setImmediate(() => the && fire('agent_resource ' + event.state, event));   // nobody answers from within the notice
          if (event.type === 'compact') fire(`compact ${event.mode} ${event.phase}`, event);
          if (asks[event.type] && (event.type === 'permission_paused' || !(drawn.patience && event.type === 'permission_request'))) setImmediate(() => answer(asks[event.type], event).catch(error => note('answered', { failed: error.message }, 'answers')));
        };
        const input = { sessionId: session.id, cwd: drawn.kind === 'steward' ? undefined : at, source: drawn.kind === 'steward' ? 'steward' : drawn.openedBy === 'steward' ? 'steward' : 'http', ...(drawn.delegation && !n ? { delegationPlan: drawn.delegation } : {}), ...(chosen ? { engineRoute: { engine: 'openai', providerId: provider.id, model: chosen } } : {}), message: turn.bare ? turn.message : MAIN + ' ' + (turn.message || (n ? 'And now?' : 'Look at the files and create a short report.')), onEvent, ...(turn.picture ? { attachments: [{ name: 'red.png', path: path.join(at, 'red.png'), kind: 'image' }] } : {}) };
        let timer; const late = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('the turn did not end within five minutes')), 300000); });
        await Promise.race([app.runSessionTurn(input), late]).then(result => note('result', result), error => note('result', { threw: error.message, code: error.code })).finally(() => clearTimeout(timer));
        for (let i = 0; i < 1000 && (app.turnOutcomePending.has(session.id) || app.turnSettlers.has(session.id) || runsOf(session.id)); i++) await sleep(5);
        await sleep(20);
      }
      release(); if (the.folderHeld) app.releaseResourceLease(the.folderHeld);
      for (let i = 0; i < 1000 && (i < 1 || the.running); i++) await sleep(5);   // a tool that was left behind writes its file first
      note('still taken', taken());
      const disk = await app.loadSession(session.id);
      note('on disk', disk);
      note('files', Object.fromEntries(tree(at).filter(f => !/[\\/]big\d/.test(f)).map(f => [path.relative(at, f), fs.readFileSync(f, 'utf8')])));
    } catch (error) { note('broken', { message: error.message, stack: String(error.stack).split('\n').slice(0, 4) }); }
    release(); app.mcpClients.delete('lab');
    const rows = the.rows; the = null;
    fs.writeSync(out, JSON.stringify({ seed, loose: drawn.loose === true, rows }) + '\n');
  }
  fs.closeSync(out);
  if (inspector) inspector.post('Profiler.takePreciseCoverage', (error, taken) => {
    const file = taken?.result.find(r => /[\\/]app[\\/]server\.js$/.test(r.url));
    // Places in the text that was given, not in the one that ran: `fixed` has moved everything behind it.
    const start = text => text.indexOf('async function runOpenAiTurn('), by = start(ran) - start(source);
    fs.writeFileSync(job.coverage, JSON.stringify((file?.functions || []).map(f => ({ ...f, ranges: f.ranges.map(r => ({ ...r, startOffset: r.startOffset - by, endOffset: r.endOffset - by })) }))));
  });
  await app.flushWorkbenchLogs().catch(() => {});
  fake.closeAllConnections(); fake.close();
}
main(JSON.parse(fs.readFileSync(process.argv[2], 'utf8'))).then(() => process.exit(0), error => { console.error(error); process.exit(1); });
