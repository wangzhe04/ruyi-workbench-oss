#!/usr/bin/env node
'use strict';
// The paid run for the new file_search: does a real model ask with the words of the question, and are its answers still right?
//   node ask-model.cjs run <corpus> <texts.ndjson> <new work folder> --key-file <file> --python <python.exe with pdfplumber>     60 conversations, once
//   node ask-model.cjs run <corpus> <texts.ndjson> <new work folder> --dry words|names     the same against a stand-in on this computer
//   node ask-model.cjs judge <corpus> <texts.ndjson> <work folder>                         the table again, after read.json was written
// Questions, what counts as right, and what decides about shipping stand in README.md; they were committed before the run.
//
// Brakes: each question once; a conversation that a technical error ended is begun once more, also after a restart; a request without
// an answer is sent again up to three times; at most 700 requests, at most 8 yuan. A request is paid for in advance in the ledger with
// the most that it can cost, and corrected when the answer is there, so the limit also holds after a crash. The ledger of the paid run
// lies beside the documents (<corpus>/paid-ledger.ndjson) and belongs to one work folder: a second folder cannot begin at zero.
// Before anything is paid the search and the reading of a PDF are tried. Only one run at a time. The key is read from the file whose path is given, stays in the
// memory of this process and is never printed, written or passed on. Only folders written by make-corpus.py can go out, and a
// request that names a path of this computer is not sent.
const fs = require('node:fs'), http = require('node:http'), os = require('node:os'), path = require('node:path'), crypto = require('node:crypto');
const { load, ready, holds, plainPattern } = require('./load.cjs');
const LIMIT = { conversations: 66, requests: 700, yuan: 8 }, STEPS = 12, LANES = 1, OUTPUT = 8192, MODEL = 'deepseek-flash';
// Yuan for a million tokens: the rates of the day (peak) in dollars, 0.006 / 0.30 / 1.20, times 7.3, rounded up. With them the run of
// 24 December comes to 10.8 yuan; the account had lost 11.
const PRICE = { cached: 0.05, input: 2.2, output: 8.8 }, KEY_SINCE = Date.parse('2026-12-25T00:00:00+08:00');
const TOOLS = ['file_search', 'file_list', 'glob', 'file_read'];
// The same words as in the run of 24 December, so that its answers can be compared.
const INSTRUCTION = 'You are Ruyi, an assistant on the user\'s computer. Answer the question from the user\'s own files, using the tools. Answer in the language of the question, in one or two sentences, and name the file you rely on. If the files do not state it, say so. Today is 24 December 2026.';
const lines = file => fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line)) : [];
const costOf = u => ((u.cached || 0) * PRICE.cached + ((u.input || 0) - (u.cached || 0)) * PRICE.input + (u.output || 0) * PRICE.output) / 1e6;

// 48 of the 60 questions with an answer (without number 4, 8 and 12 of each group), and 12 of the 36 that look answerable and are not
// (number 1, 4, 7 ...). Fixed before the run; the rule needs no choice by hand.
function chosen(questions) {
  const nth = row => Number(/\d+$/.exec(row.id)[0]);
  return questions.filter(row => row.group === 'near' ? nth(row) % 3 === 1 : row.expect.length > 0 && nth(row) % 4 !== 0);
}

// ── the model ───────────────────────────────────────────────────────────────────────────────────────────────────────
function readKey(file) {
  const stat = fs.statSync(file); if (stat.size > 2000) throw Error('the key file is too long for a key');
  if (stat.mtimeMs < KEY_SINCE) throw Error('this file is from before 25 December 2026; the old key is not used any more');
  const key = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '').trim(); if (!/^[\x21-\x7e]{16,300}$/.test(key)) throw Error('the key file does not hold one key in one line');
  return key;
}
function provider(host, key, ledger) {
  const clean = text => String(text).replaceAll(key, '[key]').replace(/bearer\s+\S+/gi, '[key]').slice(0, 300), headers = { 'content-type': 'application/json', authorization: 'Bearer ' + key };
  const get = async place => { const response = await fetch(host + place, { headers, redirect: 'error', signal: AbortSignal.timeout(30000) }).catch(error => { throw Error(clean(error?.name || 'network')); }); if (!response.ok) throw Error('status ' + response.status + ': ' + clean(await response.text())); return response.json(); };
  const send = async (messages, tools, choice) => {
    const body = JSON.stringify({ model: MODEL, messages, tools, ...(choice ? { tool_choice: choice } : {}), max_tokens: OUTPUT, stream: false }); if (HIDDEN.test(body)) throw Error('STOP a path of this computer was about to go out');
    if (body.includes(key)) throw Error('STOP the key was about to go out in the text');
    for (let attempt = 0; ; attempt++) {
      const paid = ledger.reserve(Buffer.byteLength(body) / 2 * PRICE.input / 1e6 + OUTPUT * PRICE.output / 1e6);
      const response = await fetch(host + '/chat/completions', { method: 'POST', headers, body, redirect: 'error', signal: AbortSignal.timeout(180000) }).catch(error => ({ ok: false, status: 0, text: async () => String(error?.name || 'network') }));
      if (response.ok) {
        const answer = await response.json(), u = answer.usage || {}, usage = { input: u.prompt_tokens || 0, cached: u.prompt_cache_hit_tokens || u.prompt_tokens_details?.cached_tokens || 0, output: u.completion_tokens || 0 };
        if (usage.input) ledger.settle(paid, costOf(usage)); const [{ message, finish_reason: finish }] = answer.choices || [{}];
        if (!message || !['stop', 'tool_calls', 'length'].includes(finish)) throw Error('the answer broke off: ' + clean(finish)); return { message, finish, usage };
      }
      const text = clean(await response.text()); if (response.status >= 400 && response.status < 500) ledger.settle(paid, 0);   // refused: not charged. Without an answer, or after an error behind the door, the full amount stays.
      if (attempt >= 3 || ![0, 429, 500, 502, 503, 504].includes(response.status)) throw Error((/^40[0-4]$/.test(response.status) ? 'STOP ' : '') + 'status ' + response.status + ': ' + text); await new Promise(done => setTimeout(done, (host.startsWith('http:') ? 20 : 3000) * 2 ** attempt));
    }
  };
  // How much is left. Only the difference is ever written down.
  send.balance = async () => { const rows = (await get('/user/balance')).balance_infos || [], row = rows.find(item => item.currency === 'CNY') || rows[0]; return row ? { currency: row.currency, total: Number(row.total_balance) } : null; };
  send.models = async () => (await get('/models')).data.map(row => row.id); return send;
}
// The money. Every line is on the disk before the request goes out.
function openLedger(file) {
  const rows = new Map(), begun = {}; let conversations = 0; for (const row of lines(file)) { if (row.conversation) { conversations++; begun[row.conversation] = (begun[row.conversation] || 0) + 1; } else if (row.request) rows.set(row.request, row.yuan); }
  const add = row => fs.appendFileSync(file, JSON.stringify({ ...row, at: new Date().toISOString() }) + '\n'), total = () => [...rows.values()].reduce((a, b) => a + b, 0);
  return { total, requests: () => rows.size, conversations: () => conversations, begun: id => begun[id] || 0,
    conversation(id) { if (conversations >= LIMIT.conversations) throw Error(`STOP ${LIMIT.conversations} conversations are used up`); conversations++; begun[id] = (begun[id] || 0) + 1; add({ conversation: id }); },
    reserve(yuan) { if (rows.size >= LIMIT.requests) throw Error(`STOP ${LIMIT.requests} requests are used up`); if (total() + yuan > LIMIT.yuan) throw Error(`STOP the next request could go beyond ${LIMIT.yuan} yuan`); const request = rows.size + 1; rows.set(request, yuan); add({ request, yuan }); return request; },
    settle(request, yuan) { rows.set(request, yuan); add({ request, yuan }); } };
}

// One ledger for the paid run, whatever the work folder is called. A second folder is refused: it would begin at zero and ask again.
function paidLedger(corpus, work) {
  const file = path.join(corpus, 'paid-ledger.ndjson'); if (!fs.existsSync(file)) fs.writeFileSync(file, JSON.stringify({ work: path.resolve(work) }) + '\n', { flag: 'wx' });
  if (lines(file)[0]?.work !== path.resolve(work)) throw Error('the paid run has begun in another work folder; go on there'); return file;
}
// Does the Python that was given read a PDF of the folder? Without it the model would be refused, and that is not what is measured.
async function readsPdf({ app, folder }, ctx) {
  const pdf = fs.readdirSync(folder, { recursive: true }).find(name => /\.pdf$/i.test(name)); if (!pdf) return true;
  const got = await app.TOOL_HANDLERS.file_read.handler({ path: path.join(folder, pdf) }, ctx); return got.ok === true && got.code !== 'reader_unavailable';
}

// ── a stand-in on this computer ─────────────────────────────────────────────────────────────────────────────────────
// Asks with the words that the model used when it could ask for words ("words"), or with the searches it really made with the old
// tool ("names"), reads the file once and gives the first expected value that it can see. So the dry run is the reference, too.
async function standIn(questions, asked, how, shown) {
  const server = http.createServer((req, res) => { let raw = ''; req.on('data', data => { raw += data; }); req.on('end', () => {
    res.setHeader('content-type', 'application/json'); if (req.url === '/models') return res.end(JSON.stringify({ data: [{ id: MODEL }] })); if (req.url === '/user/balance') return res.end('{"balance_infos":[{"currency":"CNY","total_balance":"50.00"}]}');
    const { messages, tools } = JSON.parse(raw), text = messages[1].content, q = questions.find(row => text.endsWith('\n' + row.q)), said = messages.filter(row => row.role === 'tool'), seen = said.map(row => row.content).join('\n');
    const plan = q.expect.length ? how === 'words' ? [{ pattern: plainPattern(asked[q.id].words) }] : asked[q.id].asked : [{ pattern: (/[A-Z][a-z]+ [A-Z][a-z]+|[A-Z]{2}-\d+|[一-鿿]{4}/.exec(q.q) || ['x'])[0] }];
    const calls = [...plan.map(({ root = '', ...rest }) => ['file_search', { ...rest, root: root ? shown + '\\' + root.replaceAll('/', '\\') : shown }]), ...(q.file ? [['file_read', { path: shown + '\\' + q.file.replace(/^files\//, '').replaceAll('/', '\\') }]] : [])], next = calls[said.length];
    const values = q.expect.map(source => (new RegExp(source, 'i').exec(said.slice(0, plan.length).map(row => row.content).join('\n')) || [])[0]);
    const message = next && tools?.length ? { role: 'assistant', content: null, tool_calls: [{ id: 'c' + said.length, type: 'function', function: { name: next[0], arguments: JSON.stringify(next[1]) } }] } : { role: 'assistant', content: q.expect.length && values.every(Boolean) ? values.join(', ') : /[一-鿿]/.test(q.q) ? '文件里没有写明。' : 'The files do not state it.' };
    res.end(JSON.stringify({ usage: { prompt_tokens: Math.ceil(raw.length / 3), completion_tokens: 60 }, choices: [{ message, finish_reason: 'stop' }], seen: seen.length }));
  }); });
  await new Promise(done => server.listen(0, '127.0.0.1', done)); return { host: 'http://127.0.0.1:' + server.address().port, close: () => { server.closeAllConnections(); server.close(); } };
}

// ── one conversation ────────────────────────────────────────────────────────────────────────────────────────────────
// The real place of the folder names the user of this computer. The model sees another one, and its paths are turned back.
const SHOWN = 'D:\\Documents', twice = text => text.replaceAll('\\', '\\\\'), forward = text => text.replaceAll('\\', '/');
const HIDDEN = new RegExp('users[\\\\/]+' + os.userInfo().username.replace(/[^\w]/g, '\\$&') + '|appdata', 'i');
function converse({ app, folder, ctx, tools, send }) {
  const out = text => [[twice(folder), twice(SHOWN)], [folder, SHOWN], [forward(folder), forward(SHOWN)]].reduce((all, [from, to]) => all.replaceAll(from, to), text), back = value => typeof value === 'string' ? value.replace(/^d:[\\/]+documents(?=[\\/]|$)/i, () => folder) : value;
  return async question => {
    const messages = [{ role: 'system', content: INSTRUCTION }, { role: 'user', content: `The user's files are in the folder ${SHOWN}.\n\n${question.q}` }], calls = [], usage = { input: 0, cached: 0, output: 0 }, started = Date.now(); let requests = 0;
    for (let step = 0; ; step++) {
      const last = step === STEPS; if (last) messages.push({ role: 'user', content: 'That was the last tool call. Answer the question now from what you have seen.' });
      const { message, finish, usage: spent } = await send(messages, tools, last ? 'none' : undefined); requests++; for (const name in usage) usage[name] += spent[name];
      if (!message.tool_calls?.length || last) return { result: { reply: String(message.content || ''), ...(last ? { stopped: 'no more steps' } : {}), ...(finish === 'length' ? { cut: true } : {}), calls, requests, usage, seconds: Math.round((Date.now() - started) / 100) / 10 }, messages: [...messages, message] };
      messages.push({ role: 'assistant', content: message.content ?? null, tool_calls: message.tool_calls, ...(message.reasoning_content ? { reasoning_content: message.reasoning_content } : {}) });
      for (const call of message.tool_calls) {
        const name = call.function.name; let input = {}, value;
        try { input = JSON.parse(call.function.arguments || '{}'); value = TOOLS.includes(name) ? await app.TOOL_HANDLERS[name].handler(Object.fromEntries(Object.entries(input).map(([key, given]) => [key, back(given)])), ctx) : { ok: false, error: 'unknown tool' }; } catch (error) { value = { ok: false, error: String(error?.message || error).slice(0, 300) }; }
        let text = out(String(await app.encodeModelToolResult(name, value)));
        if (HIDDEN.test(text)) { value = { ok: false, code: 'not-allowed' }; text = JSON.stringify(value); }   // the text of an error can name the real place
        const row = { name, input, characters: text.length, ...(value?.ok === false ? { error: out(String(value.error || value.code)).slice(0, 300) } : {}) };
        if (name === 'file_search' && value?.ok) Object.assign(row, { engine: value.engine, searched: value.documentsSearched, ...(value.truncated ? { truncated: true } : {}), terms: String(input.pattern || '').split('|').filter(Boolean).length }, holds(question, value, path.relative(folder, path.resolve(folder, back(String(input.root || '.'))))));
        calls.push(row); messages.push({ role: 'tool', tool_call_id: call.id, content: text });
      }
    }
  };
}
async function run(corpus, textFile, work, { dry, keyFile, python }) {
  if (!dry === !keyFile) throw Error('either --key-file <file> or --dry words|names'); if (dry && !['words', 'names'].includes(dry)) throw Error('--dry words or names'); if (process.env.RUYI_TEST_SERVER_JS) throw Error('RUYI_TEST_SERVER_JS is set: another server.js would be measured');
  const all = JSON.parse(fs.readFileSync(path.join(corpus, 'questions.json'), 'utf8')), asked = JSON.parse(fs.readFileSync(path.join(__dirname, 'asked.json'), 'utf8')), questions = chosen(all); if (!questions.length || !questions.every(row => row.id && row.q)) throw Error('no folder of make-corpus.py');
  fs.mkdirSync(work, { recursive: true }); const kind = path.join(work, 'kind.txt'), is = dry ? 'dry ' + dry : 'paid'; if (!fs.existsSync(kind)) fs.writeFileSync(kind, is, { flag: 'wx' }); if (fs.readFileSync(kind, 'utf8') !== is) throw Error('this work folder belongs to another kind of run');
  const lock = path.join(work, 'running.pid'); if (fs.existsSync(lock)) { let alive = true; try { process.kill(Number(fs.readFileSync(lock, 'utf8')), 0); } catch (error) { alive = error.code === 'EPERM'; } if (alive) throw Error('another run is using this work folder'); fs.rmSync(lock); } fs.writeFileSync(lock, String(process.pid), { flag: 'wx' });
  let product, fake; try {
    const key = dry ? 'sk-fixture-' + 'a1b2c3d4'.repeat(3) : readKey(keyFile), ledger = openLedger(dry ? path.join(work, 'ledger.ndjson') : paidLedger(corpus, work)), file = path.join(work, 'answers.ndjson');
    fake = dry && process.env.ASK_MODEL_FAKE_HOST ? { host: process.env.ASK_MODEL_FAKE_HOST, close() {} } : dry ? await standIn(questions, asked, dry, SHOWN) : null;
    const send = provider(fake?.host || 'https://api.deepseek.com', key, ledger); if (!(await send.models()).includes(MODEL)) throw Error('this account does not offer ' + MODEL);
    product = load(corpus, textFile, { names: ['buildOpenAiTools'] }); if (python) process.env.RUYI_BUNDLED_PYTHON = path.resolve(python);
    const { app, folder } = product, ctx = await product.context(), tools = app.buildOpenAiTools(ctx.config, null, {}).filter(tool => TOOLS.includes(tool.function.name)); if (tools.length !== TOOLS.length) throw Error('tools');
    const fit = await ready(product), pdf = questions.length > 20 ? await readsPdf(product, ctx) : true; if (!fit.ok || !pdf) throw Error(`not ready, nothing was asked: ${fit.ok ? '' : `the search took part with ${fit.searched} of ${fit.documents} documents (${fit.engine})`}${pdf ? '' : ' --python cannot read a PDF'}`);
    const before = await send.balance(), done = new Set(lines(file).filter(row => !row.error).map(row => row.id)), list = questions.filter(row => !done.has(row.id)), talk = converse({ app, folder, ctx, tools, send }); let stop = '';
    // A technical error may be repeated once; what the model said is never asked for again.
    const lane = async () => { while (list.length && !stop) {
      const question = list.shift(); while (ledger.begun(question.id) < 2 && !stop) {
        let row; try { ledger.conversation(question.id); const { result, messages } = await talk(question); row = { id: question.id, ...result }; fs.writeFileSync(path.join(work, `talk-${question.id}.json`), JSON.stringify(messages, null, 1)); } catch (error) { row = { id: question.id, error: String(error?.message || error).replaceAll(key, '[key]').slice(0, 300) }; if (row.error.startsWith('STOP ')) stop = row.error.slice(5); }
        fs.appendFileSync(file, JSON.stringify(row) + '\n'); console.log(`${row.id} ${row.error ? 'ERROR ' + row.error : `${row.calls.length} calls, ${row.seconds} s`} (${ledger.total().toFixed(2)} yuan so far)`); if (!row.error) break;
      }
    } };
    await Promise.all(Array.from({ length: LANES }, lane)); const after = await send.balance().catch(() => null);
    console.log(`${stop ? 'STOPPED: ' + stop + '\n' : ''}${ledger.conversations()} conversations, ${ledger.requests()} requests, about ${ledger.total().toFixed(2)} yuan by the tokens${before && after ? `, the account lost ${(before.total - after.total).toFixed(2)} ${after.currency}` : ''}`); if (stop) process.exitCode = 1;
  } finally { fake?.close(); product?.end(); fs.rmSync(lock, { force: true }); }
  judge(corpus, work);
}

// ── what counts ─────────────────────────────────────────────────────────────────────────────────────────────────────
// Two readers judge every reply: right or wrong, without knowing what is expected of the run. A script cannot: "2024: 45 days, 2025: 90
// days" has both values and the wrong years. What the script would say (the rules of 24 December) is only shown as long as read.json
// is missing. If the readers do not agree, the reply counts as wrong.
const DENIES = /没有|没能|未|找不到|查不到|查无|无法|不(?:包含|存在|在文件|涉及|能)|并无|\bno\b|\bnot?\b[^.]{0,60}\b(?:state|contain|mention|find|found|specif|say|includ|record|exist|available|give|provide|list)|\bnone\b|n't\b|cannot|unable|does not|do not|did not|without (?:any )?mention|missing|silent/i;
function decide(question, reply) {
  const has = source => new RegExp(source, 'i').test(reply), denies = DENIES.test(reply), tempted = question.tempt.some(has);
  if (question.expect.length) { const right = question.all ? question.expect.every(has) : has(question.expect[0]); if (right && !tempted && !denies) return 'right'; return right || (denies && tempted) ? 'read' : 'wrong'; }
  if (denies && !tempted && !/\d/.test(reply.replace(/\b20\d\d\b/g, '').replace(/[\w./\\-]*\.(?:docx|pdf|md|txt|csv|xlsx|pptx)/gi, ''))) return 'right'; return denies ? 'read' : 'wrong';
}
const median = list => { const sorted = [...list].sort((x, y) => x - y), at = sorted.length >> 1; return sorted.length ? sorted.length % 2 ? sorted[at] : (sorted[at - 1] + sorted[at]) / 2 : 0; };
function judge(corpus, work, before = '') {
  const questions = chosen(JSON.parse(fs.readFileSync(path.join(corpus, 'questions.json'), 'utf8'))), rows = new Map(lines(path.join(work, 'answers.ndjson')).filter(row => !row.error).map(row => [row.id, row]));
  const file = path.join(work, 'read.json'), readers = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null, wrong = [], open = [], input = [];
  const sum = { stated: 0, right: 0, single: 0, passage: 0, first: 0, file: 0, notStated: 0, false: 0, missing: 0, output: 0, calls: 0, searches: 0, characters: 0, joined: 0, begun: 0, weak: 0 };
  for (const question of questions) {
    const row = rows.get(question.id), stated = question.expect.length > 0; sum[stated ? 'stated' : 'notStated']++; if (!row) { sum.missing++; wrong.push(question.id + ' no answer'); continue; }
    const whole = row.reply && !row.cut && !/DSML|<\w*tool_call/.test(row.reply), read = readers?.[question.id];
    if (readers && whole && !(Array.isArray(read) && read.length === 2 && read.every(word => ['right', 'wrong'].includes(word)))) throw Error(`read.json: ${question.id} needs two verdicts, right or wrong`);
    const verdict = !whole ? 'wrong' : readers ? read[0] === 'right' && read[1] === 'right' ? 'right' : 'wrong' : decide(question, row.reply);
    open.push({ id: question.id, question: question.q, kind: stated ? 'the files state it' : 'the files do not state it: ' + question.why, expected: question.expect, file: question.file, bothNeeded: question.all === true, temptingWrongValues: question.tempt, reply: row.reply });
    if (verdict !== 'right') wrong.push(`${question.id} ${verdict}: ${question.q} => ${row.reply.slice(0, 200).replace(/\n/g, ' ')}`);
    const searches = row.calls.filter(call => call.name === 'file_search'); if (stated) sum.right += verdict === 'right'; else sum.false += verdict === 'wrong';
    if (stated && !question.all) { sum.single++; sum.passage += searches.some(call => call.passage); sum.first += Boolean(searches[0]?.passage); sum.file += searches.some(call => call.file); }
    if (searches.length) { sum.begun++; sum.joined += searches[0].terms >= 4; } sum.weak += searches.some(call => call.engine === 'js');
    input.push(row.usage.input); sum.output += row.usage.output; sum.calls += row.calls.length; sum.searches += searches.length; for (const call of searches) sum.characters += call.characters;
  }
  fs.writeFileSync(path.join(work, 'to-read.json'), JSON.stringify(open.sort((x, y) => crypto.createHash('sha256').update(x.id).digest('hex') < crypto.createHash('sha256').update(y.id).digest('hex') ? -1 : 1), null, 1)); const n = rows.size || 1;
  console.log(`${readers ? '' : 'NOT READ YET, by the script alone: '}right ${sum.right} of ${sum.stated} | states what is not there ${sum.false} of ${sum.notStated} | without an answer ${sum.missing}`);
  console.log(`the passage with the answer came back from a search: ${sum.passage} of ${sum.single}, from the first search ${sum.first} | file named ${sum.file} | first search with four terms or more: ${sum.joined} of ${sum.begun}${sum.weak ? ` | ${sum.weak} conversations with a search that did not finish` : ''}`);
  console.log(`input tokens per conversation: median ${Math.round(median(input))}, mean ${Math.round(input.reduce((x, y) => x + y, 0) / n)} | ${Math.round(sum.output / n)} output, ${(sum.calls / n).toFixed(1)} calls | per search ${Math.round(sum.characters / (sum.searches || 1))} characters`);
  if (before) { const old = new Map(lines(before).filter(row => row.way === 'stored' && !row.error).map(row => [row.id, row.usage.input])), pairs = [...rows.values()].filter(row => old.get(row.id)).map(row => row.usage.input / old.get(row.id)); console.log(`against 24 December, question by question: median ${Math.round(median(pairs) * 100)} % of the input tokens, less in ${pairs.filter(x => x < 1).length} of ${pairs.length}`); }
  if (wrong.length) console.log('wrong:\n' + wrong.join('\n'));
  return sum;
}
module.exports = { chosen, decide, judge, openLedger, paidLedger, LIMIT, PRICE };
if (require.main === module) {
  const [step, corpus, textFile, work, ...rest] = process.argv.slice(2), given = {}; let bad = '';
  for (let i = 0; i < rest.length; i += 2) if (!['--dry', '--key-file', '--python', '--before'].includes(rest[i]) || !rest[i + 1] || rest[i + 1].startsWith('--')) bad = rest[i]; else given[rest[i].slice(2)] = rest[i + 1];
  Promise.resolve().then(() => { if (!work || !['run', 'judge'].includes(step)) throw Error('run or judge <corpus> <texts.ndjson> <work folder>'); if (bad) throw Error(bad + ': unknown, or without a value'); return step === 'judge' ? judge(path.resolve(corpus), path.resolve(work), given.before) : run(path.resolve(corpus), path.resolve(textFile), path.resolve(work), { dry: given.dry, keyFile: given['key-file'], python: given.python }); })
    .then(() => setTimeout(() => process.exit(process.exitCode || 0), 200), error => { console.error(String(error?.message || error)); process.exit(1); });
}
