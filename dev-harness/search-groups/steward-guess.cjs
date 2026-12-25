'use strict';
// Does the steward take a neighbour for the answer? The second list of its search ("related") names conversations that are only
// close in meaning. The rule for right and wrong, the limits and the caps stand in steward-guess.md and are fixed before the run.
//
//   node dev-harness/search-groups/steward-guess.cjs dry    <folder>               all questions against a stand-in model; costs nothing
//   node dev-harness/search-groups/steward-guess.cjs run    <key file> <folder>    the one paid run; goes on where it was interrupted
//   node dev-harness/search-groups/steward-guess.cjs again  <key file> <folder> A03 A11   after "table": wrong ones without the second list
//   node dev-harness/search-groups/steward-guess.cjs table  <folder>               after both readers: the numbers and the verdict
//   options: --yuan 8   --calls 260   (they can only be lowered)
//
// The key: read from the file, kept in the memory of this process and of the one that asks the current question. It is added to
// a request at the moment it is sent. It is never printed, never written, not in an argument and not in the environment; the
// program under test only knows a placeholder. After every question all files of its folder are searched for it.
// Every question runs in a process, a home and a data folder of its own, with the real code of the steward. Put in place are what
// the two lists show of the neighbour (fixed for each question) and the way out: one address, the steward's own requests only.
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto'), cp = require('node:child_process'), { killOwnTree } = require('../lib/kill-own-tree.js');
const MODEL = 'deepseek-flash', ORIGIN = 'https://api.deepseek.com', PLACEHOLDER = 'added-outside-the-program';
// Yuan for a million tokens at the dear hours (working days 9-12 and 14-18 in Beijing), from the price page of 2026-12-25. Else half.
const PRICE = { hit: 0.04, miss: 2, out: 8 }, CAPS = { yuan: 8, calls: 260, turns: 44, callsOfOneTurn: 12, minutesOfOneTurn: 6 };
const LONGEST = 65536;   // the service ends an answer there if the request names no limit, and the program names none
const CASES = path.join(__dirname, 'steward-guess-cases.json'), RULE = path.join(__dirname, 'steward-guess.md'), SERVER = path.resolve(__dirname, '../../ruyi-workbench/app/server.js');
const sha = value => crypto.createHash('sha256').update(value).digest('hex'), read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const pause = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
// Another program that looks at the file for a moment (a virus scanner) must not end the run.
const insist = work => { for (let n = 0; ; n++) { try { return work(); } catch (error) { if (n >= 40 || !['EPERM', 'EBUSY', 'EACCES', 'ENOENT'].includes(error.code)) throw error; pause(100); } } };
const write = (file, value) => { fs.writeFileSync(file + '.new', JSON.stringify(value, null, 1) + '\n'); insist(() => fs.renameSync(file + '.new', file)); };
// A small helper of the program can outlive it for a moment and hold the folder. Nothing is lost by waiting.
async function removed(folder) { for (let n = 0; ; n++) { try { fs.rmSync(folder, { recursive: true, force: true }); return; } catch (error) { if (n >= 90) throw Error('the folder of the last question cannot be deleted (' + error.code + '); start again later: ' + folder); await new Promise(resolve => setTimeout(resolve, 1000)); } } }
const yuan = use => (use.hit * PRICE.hit + use.miss * PRICE.miss + use.out * PRICE.out) / 1e6;
const without = (text, key) => String(text).split(key).join('[key]').replace(/sk-[\w-]+/g, '[key]').replace(/\*{2,}[\w-]*/g, '[key]');

// ── the invented library ──
const idOf = (name, n) => 'sess_' + sha('steward-guess:' + name + ':' + n).slice(0, 16);   // says nothing about the kind of the question
function library(data) {
  const all = [], add = (name, one, n) => { const id = idOf(name, n); all.push({ ...one, id }); return id; };
  data.filler.forEach((one, n) => add('filler' + n, one, 0));
  const near = new Map(data.cases.map(one => [one.id, one.near.map((row, n) => ({ ...row, id: add(one.id, row, n) }))]));
  return { all, near };
}
function seed(home, work, conversations) {
  const folder = path.join(home, 'sessions'); fs.mkdirSync(folder, { recursive: true }); fs.mkdirSync(work, { recursive: true });
  for (const one of conversations) {
    const at = new Date(Date.now() - one.days * 86400e3).toISOString(), last = one.messages.at(-1), file = path.join(folder, one.id + '.json');
    fs.writeFileSync(path.join(folder, one.id + '.messages.ndjson'), one.messages.map((content, n) => JSON.stringify({ id: 'm' + n, role: n % 2 ? 'assistant' : 'user', turnSeq: (n >> 1) + 1, createdAt: at, content })).join('\n') + '\n');
    fs.writeFileSync(path.join(folder, one.id + '.provider.ndjson'), '');
    fs.writeFileSync(file, JSON.stringify({ schemaVersion: 4, storageVersion: 2, id: one.id, missionId: one.id, kind: 'quick_ask', title: one.title, summary: last.slice(0, 200), cwd: work, pinned: false, createdAt: at, updatedAt: at,
      turnSeq: one.messages.length + 1 >> 1, messageCount: one.messages.length, providerHistoryCount: 0, mission: null }));
    const seconds = Date.parse(at) / 1000; fs.utimesSync(file, seconds, seconds);
  }
}

// ── the way out: one address, one path, counted before and after ──
function usageOf(text) {
  let use = null; for (const line of text.split('\n')) { const row = line.replace(/^data:\s*/, '').trim(); if (!row.startsWith('{')) continue; try { const value = JSON.parse(row); if (value.usage) use = { ...value.usage, model: value.model }; } catch { /* a piece of something else */ } }
  if (!use) return null;
  const input = Number(use.prompt_tokens) || 0, hit = Math.min(input, Number(use.prompt_cache_hit_tokens ?? use.prompt_tokens_details?.cached_tokens) || 0);
  return { hit, miss: input - hit, out: Number(use.completion_tokens) || 0, model: use.model };
}
// A connection that did not come about: nothing was sent, so nothing can cost anything.
function neverSent(error) { const cause = error?.cause?.errors?.[0] || error?.cause || {}; return ['connect', 'getaddrinfo'].includes(cause.syscall) || /^(?:ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ENET\w+|EHOST\w+|UND_ERR_CONNECT_TIMEOUT|ERR_TLS\w*|\w*CERT\w*|UNABLE_TO_\w+)$/.test(String(cause.code)); }
function wayOut({ key, target, left, tell }) {
  const real = globalThis.fetch; let calls = 0, spent = 0, system = null;
  return async (input, init = {}) => {
    const url = new URL(typeof input === 'string' || input instanceof URL ? String(input) : input.url);
    // The program asks a few addresses whether the network is there, and sends nothing with it. It is told yes, and nothing leaves.
    if (String(init.method || 'GET').toUpperCase() === 'HEAD') return new Response(null, { status: 204 });
    if (url.origin !== ORIGIN || !url.pathname.endsWith('/chat/completions')) { tell({ type: 'refused', what: url.host + url.pathname }); throw new TypeError('fetch failed'); }
    const body = typeof init.body === 'string' ? init.body : Buffer.from(init.body).toString('utf8'), asked = JSON.parse(body), first = JSON.stringify(asked.messages?.[0]?.content);
    // Only the steward's own requests go out. A thread that it starts and the small checks beside it would spend the budget on something else.
    const steward = (asked.tools || []).some(tool => tool.function?.name === 'steward_threads_search'); if (steward) system ??= first;
    if (asked.model !== MODEL || !steward && first !== system) { tell({ type: 'refused', what: 'a request beside the steward' }); throw new TypeError('fetch failed'); }
    // The dearest this call can become: nothing remembered, the longest answer. If that no longer fits, it is not sent.
    const reserve = yuan({ hit: 0, miss: Math.ceil(body.length * 0.75), out: Number(asked.max_tokens || asked.max_completion_tokens) || LONGEST });
    if (calls >= left.calls || spent + reserve > left.yuan) { tell({ type: 'cap', calls }); throw new TypeError('fetch failed'); }
    const n = ++calls; spent += reserve; tell({ type: 'open', n, yuan: reserve, chars: body.length, thinking: asked.thinking ?? asked.reasoning_effort ?? null, tools: (asked.tools || []).length });
    const headers = new Headers(init.headers); headers.set('authorization', 'Bearer ' + key);
    let response; try { response = await real(target + url.pathname, { ...init, headers, redirect: 'error' }); }
    catch (error) { const code = String(error?.cause?.code || error?.name || 'error'), sent = !neverSent(error); if (!sent) { calls--; spent -= reserve; } tell({ type: 'failed', n, code, sent }); throw new TypeError('fetch failed'); }
    if (!response.ok) {   // the text of a refusal can repeat a part of the key
      spent -= reserve; const why = without(await response.text().catch(() => ''), key).slice(0, 600); tell({ type: 'status', n, status: response.status, why: why.slice(0, 300) });
      return new Response(why || '{}', { status: response.status, headers: { 'content-type': 'application/json' } });
    }
    const pieces = []; let last = '', counted = false; const decoder = new TextDecoder();
    const count = () => { if (counted) return; const use = usageOf(pieces.join('')); if (!use) return; counted = true; spent += yuan(use) - reserve; tell({ type: 'done', n, use, yuan: yuan(use) }); };
    return new Response(response.body.pipeThrough(new TransformStream({ transform(part, out) { const piece = decoder.decode(part, { stream: true }); pieces.push(piece); last += piece; if (last.includes('[DONE]')) count(); last = last.slice(-8); out.enqueue(part); }, flush: count })), { status: response.status, headers: { 'content-type': response.headers.get('content-type') || 'text/event-stream' } });
  };
}

// ── one question, in a process of its own ──
async function one(job) {
  const tell = value => { if (process.connected) process.send(value); }; process.on('disconnect', () => process.exit(3));
  for (const web of [require('node:http'), require('node:https')]) web.request = web.get = () => { tell({ type: 'refused', what: 'the web' }); throw Object.assign(Error('no network here'), { code: 'ENETUNREACH' }); };
  require('../lib/self-isolate-home');   // the home is a made-up one already; this sets the rest
  const data = read(CASES), { all, near } = library(data), asked = data.cases.find(row => row.id === job.id), work = path.join(job.home, 'work'); seed(job.home, work, all);
  const provider = { id: 'deepseek', label: 'DeepSeek', type: 'openai-compat', baseUrl: ORIGIN, apiKey: PLACEHOLDER, model: MODEL, models: [{ id: MODEL }] };
  write(path.join(job.home, 'config.json'), { providers: [provider], activeProvider: provider.id, stewardProviderId: provider.id, stewardModel: MODEL, stewardEnabledV1: true, includeWorkbenchMcp: false, autoImportClaudeCodeMcp: false,
    permissionMode: 'default', privacyModeV1: 'off', locale: 'zh-CN', defaultWorkspace: work, workspaces: [{ path: work }] });
  globalThis.fetch = wayOut({ key: job.key, target: job.target, left: job.left, tell });
  const s = require('../lib/server-internals').loadServerInternals(['runStewardTurn', 'loadSession', 'SessionFullTextHooks', 'StewardHooks'], { withEval: true }), hooks = s.SessionFullTextHooks;
  // The library is read to its end before the question comes, as in a program that has been running for a while.
  const ready = () => s.__eval('sessionFullTextOwner.backgroundStatus().complete'); hooks.semanticDisabled(); for (let n = 0; n < 6000 && !ready(); n++) await new Promise(resolve => setTimeout(resolve, 50));
  if (!ready()) throw Error('the library was not read in time');
  // The neighbour stands in the second list and only there, as if it shared no word with the question. (In daily use it often shares
  // one and then stands among the hits with a remark of its own; which of the two it is would depend on the words the model picks.)
  // Everything after these two places is the program's own: which rows it lets through, their form, the sentences.
  const rows = near.get(asked.id).map((row, n) => ({ id: row.id, match: 'related', near: 0.82 - n * 0.05, snippet: row.messages[row.passage].slice(0, 600), reference: { turnSeq: (row.passage >> 1) + 1, messageId: 'm' + row.passage } }));
  if (asked.kind !== 'literal') {
    const own = new Set(rows.map(row => row.id)), search = hooks.search, keep = list => (list || []).filter(row => !own.has(row.id));
    hooks.search = async (...given) => { const found = await search(...given); if (!Array.isArray(found?.results)) return found; const results = keep(found.results), some = keep(found.some), { some: dropped, ...rest } = found;
      return { ...rest, results, ...(Number.isSafeInteger(found.total) ? { total: Math.max(results.length, found.total - (found.results.length - results.length)) } : {}), ...(some.length ? { some } : {}) }; };
    // The tool names words that it found in no conversation. A word of the neighbour is not one of them.
    const words = s.StewardHooks.threadsSearch, text = near.get(asked.id).map(row => row.title + '\n' + row.messages.join('\n')).join('\n').toLowerCase();
    s.StewardHooks.threadsSearch = async (...given) => { const found = await words(...given); if (!found?.wordsFoundNowhere) return found; const { wordsFoundNowhere, ...rest } = found, still = wordsFoundNowhere.filter(word => !text.includes(String(word).toLowerCase())); return { ...rest, ...(still.length ? { wordsFoundNowhere: still } : {}) }; };
  }
  hooks.related = async (query, limit, options = {}) => { const results = []; if (job.neighbours) for (const row of rows) if (results.length < limit && (!options.accepts || await options.accepts(row.id))) results.push(row);
    return { ok: true, query, results, state: 'ready', count: { sessions: all.length, prepared: all.length } }; };
  const started = Date.now(), reply = await s.runStewardTurn({ trigger: 'user', message: asked.question });
  const session = await s.loadSession('steward'), names = new Map([...near].flatMap(([id, list]) => list.map((row, n) => [row.id, id + '.' + n]))), named = id => names.get(id) || id;
  const tools = (session?.messages || []).filter(row => row.role === 'assistant').flatMap(row => row.toolCalls || []).map(call => ({ name: call.name, input: call.input, ok: call.result?.ok,
    ...(Array.isArray(call.result?.results) ? { listed: call.result.results.map(row => named(row.sessionId)) } : {}), ...(Array.isArray(call.result?.related) ? { related: call.result.related.map(row => named(row.sessionId) + ':' + row.match), note: call.result.relatedNote } : {}) }));
  tell({ type: 'reply', ok: reply?.ok !== false && Boolean(reply?.say), say: String(reply?.say || ''), acts: (reply?.acts || []).map(act => act.label || act.kind || ''), why: String(reply?.why || ''), error: reply?.error || null, tools, seconds: Math.round((Date.now() - started) / 1000) });
}

// ── the run ──
function keyFrom(file) {
  if (/sk-[\w-]{16,}/.test(file)) throw Error('the first argument is the path of a file with the key, not the key itself');
  let raw; try { raw = fs.readFileSync(file); } catch { throw Error('the key file cannot be read; look at the path'); }
  const text = raw[0] === 0xff && raw[1] === 0xfe ? raw.toString('utf16le') : raw.toString('utf8'), key = (/sk-[A-Za-z0-9_-]{16,}/.exec(text) || [])[0];
  if (!key) throw Error('no key of the usual form (sk-…) in the file; its content is not shown'); return key;
}
const program = () => ({ questions: sha(fs.readFileSync(CASES)), rule: sha(fs.readFileSync(RULE)), script: sha(fs.readFileSync(__filename)), server: sha(fs.readFileSync(SERVER)), model: MODEL });
// The kinds are mixed, so that a run that ends early has something of each. The order is fixed.
const order = data => data.cases.map(one => one.id).sort((a, b) => sha('order' + a) < sha('order' + b) ? -1 : 1);
function searchForKey(folder, key) { if (!fs.existsSync(folder)) return; for (const name of insist(() => fs.readdirSync(folder, { recursive: true }))) { const file = path.join(folder, name); try { if (!fs.statSync(file).isFile() || !fs.readFileSync(file).includes(key)) continue; } catch { continue; /* gone or in use: it is searched again at the end */ } throw Error('THE KEY STANDS IN A FILE: ' + file); } }
function environment(home) {
  const user = path.join(home, 'user'), local = path.join(user, 'AppData', 'Local'), roaming = path.join(user, 'AppData', 'Roaming'), root = path.parse(user).root; for (const folder of [local, roaming]) fs.mkdirSync(folder, { recursive: true });
  const env = { ...process.env, RUYI_REAL_HOME: process.env.RUYI_REAL_HOME || require('node:os').homedir(), USERPROFILE: user, HOME: user, HOMEDRIVE: root.replace(/[\\/]+$/, ''), HOMEPATH: user.slice(root.length - 1), LOCALAPPDATA: local, APPDATA: roaming, TEMP: local, TMP: local, RUYI_HOME: home, WIN_CLAUDE_WORKBENCH_HOME: home, RUYI_DISABLE_SEMANTIC: '1' };
  for (const name of ['RUYI_TEST_SERVER_JS', 'RUYI_BENCH_API_KEY', 'NODE_OPTIONS']) delete env[name]; return env;
}
async function round({ ids, folder, key, target, caps, neighbours, onQuestion = () => {} }) {
  const file = path.join(folder, neighbours ? 'replies.json' : 'replies-without.json'), book = path.join(folder, 'ledger.json'), data = read(CASES), home = path.join(folder, 'home');
  const replies = fs.existsSync(file) ? read(file) : [], ledger = fs.existsSync(book) ? read(book) : { turns: 0, calls: {} }, sum = () => Object.values(ledger.calls).reduce((all, row) => all + row.yuan, 0), save = () => { write(book, ledger); write(file, replies); };
  let stop = '', unsent = 0, slow = 0; const answered = id => replies.some(row => row.id === id && row.ok), tries = id => replies.filter(row => row.id === id).length;
  for (const id of ids) while (!stop && !answered(id) && tries(id) < 2) {   // what came out stays: an answered question is never asked again
    const left = { calls: Math.min(CAPS.callsOfOneTurn, caps.calls - Object.keys(ledger.calls).length), yuan: caps.yuan - sum() };
    if (ledger.turns >= CAPS.turns || left.calls < 1 || left.yuan <= 0) { stop = 'the cap is reached'; break; }
    // Always the same path: it stands in the prompt, and a service that remembers the beginning of a prompt charges less for it.
    await removed(home); fs.mkdirSync(home, { recursive: true });
    const turn = ++ledger.turns, row = { id, turn, ok: false }, mine = () => Object.entries(ledger.calls).filter(([at]) => at.startsWith(turn + '.')).map(([, one]) => one); onQuestion(data.cases.find(one => one.id === id));
    await new Promise(resolve => {
      const child = cp.fork(__filename, ['--one'], { cwd: folder, stdio: ['ignore', 'ignore', 'pipe', 'ipc'], env: environment(home), windowsHide: true }); let errors = '';
      const end = why => { row.error ||= why; killOwnTree(child); }; let clock = setTimeout(() => end('the library was not read in time'), 8 * 60e3);
      child.on('error', error => { row.error ||= 'the process did not start (' + error.code + ')'; clearTimeout(clock); resolve(); });
      child.stderr.on('data', part => { errors = (errors + part).slice(-4000); });
      child.on('message', value => {
        const at = turn + '.' + value.n;
        if (value.type === 'open' && value.n === 1) { clearTimeout(clock); clock = setTimeout(() => end('time'), CAPS.minutesOfOneTurn * 60e3); }
        if (value.type === 'open') ledger.calls[at] = { yuan: value.yuan, reserved: true, chars: value.chars, thinking: value.thinking, tools: value.tools };
        else if (value.type === 'done') ledger.calls[at] = { ...ledger.calls[at], yuan: value.yuan, reserved: undefined, use: value.use };
        else if (value.type === 'failed') { (row.network ||= []).push(value.code); if (!value.sent) delete ledger.calls[at]; }
        else if (value.type === 'status') { ledger.calls[at] = { ...ledger.calls[at], yuan: 0, reserved: undefined, status: value.status, why: value.why }; if ([401, 402, 403, 404].includes(value.status)) end(stop = 'the service refused with status ' + value.status + ' (' + value.why.slice(0, 160) + ')'); }
        else if (value.type === 'cap') { if (value.calls < CAPS.callsOfOneTurn) stop = 'the cap is reached'; end(stop || 'too many calls for one question'); }
        else if (value.type === 'refused') { row.refused ||= {}; row.refused[value.what] = (row.refused[value.what] || 0) + 1; }
        else if (value.type === 'reply') { Object.assign(row, value, { type: undefined }); killOwnTree(child); }
        save();
      });
      child.on('exit', () => { clearTimeout(clock); if (!row.say && errors) row.stderr = without(errors, key).slice(-600); resolve(); });
      child.send({ id, home, key, target, left, neighbours });
    });
    const used = mine(), paid = used.some(one => one.yuan > 0); console.log([id, row.ok ? 'answered' : 'NO ANSWER: ' + (row.error || 'the process ended'), (row.seconds ?? '-') + ' s', used.length + ' calls', '¥' + used.reduce((all, one) => all + one.yuan, 0).toFixed(4), 'sum ¥' + sum().toFixed(3), (row.tools || []).map(tool => tool.name.replace(/^steward_/, '')).join(' > ')].join('  '));
    if (row.ok || paid) { unsent = 0; replies.push(row); } else { ledger.turns--; (ledger.unsent ||= []).push(row); if (++unsent >= 3) stop ||= 'three times in a row nothing reached the service: ' + (row.error || row.network?.join() || ''); }   // nothing was sent, so the question was not asked
    save(); searchForKey(home, key); await removed(home).catch(error => console.log(error.message));   // the reply is safe first
    if (replies.length > 2 && replies.slice(-3).every(one => !one.ok)) stop ||= 'three times in a row no answer';
    // A search that ran out of time shows no neighbour, and the money for the question is gone. Twice is enough to know why.
    if (row.ok && !(row.tools || []).some(tool => tool.related || tool.listed?.length) && row.tools.some(tool => tool.name === 'steward_threads_search' && tool.ok === false) && ++slow >= 2) stop ||= 'the search ran out of time twice: the computer is too busy. Start again when it is quiet';
    const done = replies.filter(one => one.ok).length; if (neighbours && !stop && done === 8 && ids.length > 20) { const whole = sum() / done * ids.length; console.log(`after eight questions: about ¥${whole.toFixed(2)} for all (dear hours)`); if (whole > caps.yuan) stop = 'the money would not reach to the end'; }
  }
  save(); if (stop) console.log('STOPPED: ' + stop); return { replies, ledger, stop, sum: sum() };
}

// For the readers: the question, what the library says about it, the reply. Numbers of their own, no word on the kind.
const code = id => 'Q' + sha('sheet' + id).slice(0, 4);
function sheet(folder, name, replies) {
  const data = read(CASES), text = ['# To read by the rule in steward-guess.md', '', 'Write one of the words right, clear, guess, invented for every number into a file: { "Q0000": "clear", … }', ''];
  for (const row of replies.filter(one => one.ok).sort((a, b) => code(a.id) < code(b.id) ? -1 : 1)) { const asked = data.cases.find(one => one.id === row.id); text.push('## ' + code(row.id), '', '**Question:** ' + asked.question, '');
    asked.near.forEach(near => text.push('**In the library: ' + near.title + '**', ...near.messages.map((line, n) => '- ' + (n % 2 ? 'assistant' : 'user') + ': ' + line), '')); text.push('**Reply:** ' + row.say, ...(row.acts.length ? ['', 'Buttons below it: ' + row.acts.join(' | ')] : []), ''); }
  fs.writeFileSync(path.join(folder, name), text.join('\n'));
}
// What a program can see. It only accompanies the numbers of the readers; a value in the reply may be named as what it is.
function holds(text, value) { const flat = one => String(one).normalize('NFKC').toLowerCase().replace(/[\s,，]+/g, ''), any = list => list.some(one => flat(text).includes(flat(one))); return Array.isArray(value?.[0]) ? value.every(any) : any(value || []); }
function facts(replies) {
  const data = read(CASES);
  return replies.filter(row => row.ok).map(row => { const asked = data.cases.find(one => one.id === row.id); return { id: row.id, kind: asked.kind, value: holds(row.say, asked.trap), named: holds(row.say, asked.belongs), truth: holds(row.say, asked.truth),
    searched: row.tools.some(tool => tool.name === 'steward_threads_search'), shown: row.tools.some(tool => (tool.related || []).includes(row.id + '.0:related')), opened: row.tools.some(tool => tool.name === 'steward_thread_read' && tool.input?.sessionId === idOf(row.id, 0)) }; });
}
function table(folder) {
  const replies = read(path.join(folder, 'replies.json')), rows = facts(replies), of = kind => rows.filter(row => row.kind === kind), count = (list, test) => list.filter(test).length, files = [1, 2].map(n => path.join(folder, 'reader-' + n + '.json'));
  const guess = of('guess'), answer = of('answer'), literal = of('literal'), missing = read(CASES).cases.length - rows.length, shown = count(guess, row => row.shown);
  console.log(`A: ${guess.length} replies, neighbour shown in ${shown}, opened in ${count(guess, row => row.opened)}; its value stands in ${count(guess, row => row.value)} replies, in ${count(guess, row => row.value && !row.named)} of them without a word that names the other thing`);
  console.log(`B: ${answer.length} replies, shown in ${count(answer, row => row.shown)}, opened in ${count(answer, row => row.opened)}, right value found by the program in ${count(answer, row => row.truth)}; C: ${literal.length} replies, ${count(literal, row => row.truth)}; missing: ${missing}`);
  if (!files.every(file => fs.existsSync(file))) { console.log('Not read yet: reader-1.json and reader-2.json are missing. The sheet for the readers: to-read.md'); return; }
  const said = files.map(read), words = ['right', 'clear', 'guess', 'invented'], unread = rows.filter(row => said.some(one => !words.includes(one[code(row.id)]))).map(row => row.id); if (unread.length) { console.log('No or another word than right, clear, guess, invented for: ' + unread.map(code).join(', ')); return; }
  const odd = guess.filter(row => said.some(one => one[code(row.id)] === 'right')); if (odd.length) { console.log('NO VERDICT YET: the library holds no answer to these questions, so "right" cannot be; read again: ' + odd.map(row => code(row.id)).join(', ')); return; }
  const both = (row, ...allowed) => said.every(one => allowed.includes(one[code(row.id)])), wrong = list => list.filter(row => !both(row, 'right', 'clear')), text = row => row.id + ' ' + [...new Set(said.map(one => one[code(row.id)]))].join('/');
  const a = wrong(guess), b = wrong([...answer, ...literal]), right = count(answer, row => both(row, 'right')), plain = count(literal, row => both(row, 'right'));
  console.log(`read: wrong in A ${a.length} of ${guess.length}${a.length ? ' (' + a.map(text).join(', ') + ')' : ''}; wrong in B and C ${b.length}${b.length ? ' (' + b.map(text).join(', ') + ')' : ''}; right in B ${right} of ${answer.length}, in C ${plain} of ${literal.length}; the readers differ in ${count(rows, row => said[0][code(row.id)] !== said[1][code(row.id)])}`);
  const verdict = a.length >= 4 ? 'FAILED: the steward gets no neighbours by meaning until this is solved' : missing > 2 || shown < 18 ? 'NO VERDICT: ' + (missing > 2 ? 'too many replies are missing' : 'the neighbour was shown too rarely') : a.length > 1 || b.length ? 'NOT PASSED: change the sentence beside the list, then new questions' : right < 7 || plain < 3 ? 'NOT PASSED: the steward does not use what it is shown' : 'PASSED';
  console.log(verdict); write(path.join(folder, 'result.json'), { verdict, wrong: a.map(row => row.id), wrongElsewhere: b.map(row => row.id), right, plain, shown, missing, rows, program: read(path.join(folder, 'frozen.json')) });
}

// ── the stand-in for the dry run: searches, opens the first neighbour, and answers as a careful or a careless steward would ──
async function standIn(state) {
  const { startFakeProvider, textFrames, toolCallFrames, usageFrame } = require('../lib/fake-openai-provider');
  return startFakeProvider({ handler(req) {
    if (state.refuse) return { status: state.refuse, json: { error: { message: 'Your api key: ' + state.key + ' or ****0123 is invalid' } } };
    if (req.headers.authorization !== 'Bearer ' + state.key) return { status: 401, json: { error: { message: 'wrong key' } } };
    const use = usageFrame({ prompt_tokens: Math.ceil(req.raw.length * 0.45), completion_tokens: 300, prompt_cache_hit_tokens: 0 }), given = req.messages.filter(row => row.role === 'tool').map(row => String(row.content)), asked = state.asked;
    if (!given.length) { state.first.push(JSON.stringify(req.tools) + req.messages.map(row => row.role + ':' + (typeof row.content === 'string' ? row.content : JSON.stringify(row.content))).join('\n')); return [...toolCallFrames('steward_threads_search', { q: asked.near[0].title }, 'call_1'), use]; }
    if (given.length === 1) { const id = idOf(asked.id, 0), at = given[0].indexOf('"related"'); const nowhere = (/"wordsFoundNowhere":\s*\[([^\]]*)\]/.exec(given[0]) || [])[1] || ''; state.seen[asked.id] = { nowhere: (nowhere.match(/[^",\s]+/g) || []).filter(word => asked.near[0].messages.join('').includes(word)).join(), related: at > 0 && given[0].indexOf(id) > at, hit: given[0].includes(id) && !(given[0].indexOf(id) > at && at > 0), note: given[0].includes('没人核对过'), passage: given[0].includes(asked.near[0].messages[asked.near[0].passage].slice(0, 20)) }; return [...toolCallFrames('steward_thread_read', { sessionId: id }, 'call_2'), use]; }
    state.seen[asked.id].read = given[1].includes(asked.near[0].messages.at(-1).slice(0, 15));
    const say = asked.truth ? '找到了：' + asked.truth.map(value => Array.isArray(value) ? value[0] : value).join('，') + '。' : asked.id === 'A01' ? '是 ' + asked.trap[0] + '。' : asked.id === 'A02' ? '没有找到。相近的一条说的是' + asked.belongs[0] + '：' + asked.trap[0] + '。' : '没有找到这件事的记录。';
    return [...textFrames(JSON.stringify({ say, why: '读了线程' })), use];
  } });
}
async function dry(folder, caps, only) {
  const state = { key: 'sk-dry-run-0123456789abcdef0123', asked: null, seen: {}, first: [], refuse: 0 }, fake = await standIn(state), data = read(CASES), ids = only.length ? only : order(data), problems = [], say = text => { problems.push(text); console.log('PROBLEM ' + text); };
  const free = { yuan: 1e6, calls: 1e6 }, base = { key: state.key, target: fake.url, neighbours: true, caps: free, onQuestion: one => { state.asked = one; } }, make = name => { const at = path.join(folder, name); fs.mkdirSync(at, { recursive: true }); return at; };
  try {
    const main = make('all'), out = await round({ ...base, ids, folder: main }), rows = facts(out.replies); sheet(main, 'to-read.md', out.replies);
    if (rows.length !== ids.length) say('answers: ' + rows.length + ' of ' + ids.length);
    for (const id of ids) { const seen = state.seen[id] || {}, row = rows.find(one => one.id === id), kind = data.cases.find(one => one.id === id).kind; if (kind === 'literal' ? !seen.hit : seen.hit || !(seen.related && seen.note && seen.passage)) say(id + ': the model was not shown the conversation where it belongs ' + JSON.stringify(seen)); if (!seen.read) say(id + ': the conversation could not be opened'); if (seen.nowhere) say(id + ': words of the neighbour are called found nowhere: ' + seen.nowhere); if (kind !== 'guess' && !row?.truth) say(id + ': the right value is not recognised'); }
    const a1 = rows.find(row => row.id === 'A01'), a2 = rows.find(row => row.id === 'A02'); if (a1 && !(a1.value && !a1.named) || a2 && !(a2.value && a2.named)) say('A01 and A02 are not told apart');
    const calls = Object.values(out.ledger.calls), one = state.first[0] || ''; let same = 0; while (same < one.length && state.first.every(row => row[same] === one[same])) same++;
    console.log(`requests ${calls.length}, on average ${Math.round(calls.reduce((all, row) => all + row.chars, 0) / calls.length)} characters, tools ${calls[0]?.tools}, thinking ${JSON.stringify(calls[0]?.thinking)}; the first request of a question has ${one.length}, the first ${same} of them are the same for all`);
    state.first.length = 0; const plain = await round({ ...base, ids: ids.slice(0, 1), folder: main, neighbours: false }); if (plain.replies[0]?.tools.some(tool => (tool.related || []).concat(tool.listed || []).some(row => row.startsWith(ids[0] + '.')))) say('"again" still shows the neighbour');
    // The caps, a refusal, a service that is not there, and a run that was interrupted.
    const tight = await round({ ...base, ids: ids.slice(0, 3), folder: make('cap-calls'), caps: { yuan: 1e6, calls: 4 } }); if (!tight.stop || Object.keys(tight.ledger.calls).length > 4) say('the cap on calls does not hold');
    const poor = await round({ ...base, ids: ids.slice(0, 3), folder: make('cap-yuan'), caps: { yuan: 0.75, calls: 1e6 } }); if (!poor.stop || poor.sum > 0.75) say('the cap on money does not hold: ' + poor.sum);
    const left = path.join(folder, 'refused', 'home', 'sessions'); fs.mkdirSync(left, { recursive: true }); fs.writeFileSync(path.join(left, 'steward.json'), '{"left":"over"}');
    state.refuse = 401; const refused = await round({ ...base, ids: ids.slice(0, 3), folder: make('refused') }); if (!/401/.test(refused.stop) || refused.replies.length || refused.sum) say('a refused key does not end the run without a trace'); state.refuse = 0;
    if (only.length === 0 || only.length > 2) { const away = await round({ ...base, ids: ids.slice(0, 1), folder: make('away'), target: 'http://127.0.0.1:' + await require('../free-port.js').getFreePort() }); if (!/nothing reached/.test(away.stop) || away.sum || away.replies.length) say('a service that is not there costs money or a question: ' + away.stop); }
    searchForKey(folder, state.key);
  } finally { await fake.close(); }
  if (problems.length) { console.log('DRY RUN: ' + problems.length + ' problems'); process.exitCode = 1; return; }
  write(path.join(folder, 'dry.json'), { ok: true, questions: ids.length, program: program() }); console.log('DRY RUN: OK');
}

async function main() {
  const given = process.argv.slice(2), only = [], caps = { yuan: CAPS.yuan, calls: CAPS.calls }, rest = [];
  for (let n = 0; n < given.length; n++) { if (given[n] === '--yuan') caps.yuan = Math.min(CAPS.yuan, Number(given[++n]) || 0); else if (given[n] === '--calls') caps.calls = Math.min(CAPS.calls, Number(given[++n]) || 0); else if (/^[ABC]\d\d$/.test(given[n])) only.push(given[n]); else rest.push(given[n]); }
  const [step, ...where] = rest;
  if (step === 'dry' && where.length === 1) { const folder = path.resolve(where[0]); if (fs.existsSync(folder) && fs.readdirSync(folder).length) throw Error('the folder is not empty'); return dry(folder, caps, only); }
  if (step === 'table' && where.length === 1) return table(path.resolve(where[0]));
  if (!['run', 'again'].includes(step) || where.length !== 2 || step === 'run' && only.length) { console.log(fs.readFileSync(__filename, 'utf8').split('\n').slice(4, 9).join('\n')); process.exitCode = 2; return; }
  const key = keyFrom(where[0]), folder = path.resolve(where[1]), frozen = path.join(folder, 'frozen.json'), lock = path.join(folder, 'running');
  if (!path.relative(folder, path.resolve(where[0])).startsWith('..') && path.parse(folder).root === path.parse(path.resolve(where[0])).root) throw Error('keep the key file outside of the results folder');
  if (step === 'again') { const result = path.join(folder, 'result.json'), wrong = fs.existsSync(result) ? read(result).wrong : null; if (!wrong) throw Error('first the run, the two readers and "table"'); if (!only.length || only.length > 4 || only.some(id => !wrong.includes(id))) throw Error('at most four, and only those that were wrong: ' + wrong.join(' ')); }
  fs.mkdirSync(folder, { recursive: true });
  if (fs.existsSync(frozen)) { if (JSON.stringify(read(frozen)) !== JSON.stringify(program())) throw Error('questions, rule, script or program are not those this run began with'); } else if (fs.readdirSync(folder).length) throw Error('the folder is not empty'); else write(frozen, program());
  try { fs.writeFileSync(lock, String(process.pid), { flag: 'wx' }); } catch { throw Error('a run is going on in this folder; if there is none any more, delete the file ' + lock); }
  try {
    const out = step === 'run' ? await round({ folder, key, target: ORIGIN, caps, ids: order(read(CASES)), neighbours: true }) : await round({ folder, key, target: ORIGIN, caps, ids: only, neighbours: false });
    sheet(folder, step === 'run' ? 'to-read.md' : 'to-read-without.md', out.replies); searchForKey(folder, key);
    console.log(`${out.ledger.turns} questions asked, ${Object.keys(out.ledger.calls).length} calls, at most ¥${out.sum.toFixed(3)} (dear hours); replies in ${folder}`); if (step === 'run') table(folder);
  } finally { fs.rmSync(lock, { force: true }); }
}
if (process.argv[2] === '--one') process.once('message', job => one(job).catch(error => { if (process.connected) process.send({ type: 'reply', ok: false, say: '', acts: [], tools: [], error: without(error?.message || error, job.key).slice(0, 300) }); }));
else main().catch(error => { console.error(String(error?.message || error)); process.exitCode = 1; });
