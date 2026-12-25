'use strict';
// The brakes of the paid run, against a stand-in on this computer: node --test dev-harness/file-search/ask-model.test.cjs
const { test } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path'), http = require('node:http'), cp = require('node:child_process');
const { chosen, decide, judge, openLedger, paidLedger, LIMIT } = require('./ask-model.cjs'), { holds } = require('./load.cjs'), KEY = 'sk-fixture-' + 'a1b2c3d4'.repeat(3);
// Three small documents instead of 10,000, 12 questions, and a server that answers as `reply` says.
async function setup(t, reply = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-ask-model-')), corpus = path.join(dir, 'corpus'), work = path.join(dir, 'work'), texts = path.join(dir, 'texts.ndjson'), seen = [];
  fs.mkdirSync(path.join(corpus, 'files', 'Orbury'), { recursive: true }); const rows = [['Orbury/a.docx', 'Contract of Orbury and Marlock\nTerm of payment: 30 days'], ['Orbury/b.docx', 'Contract of Orbury and Hollis\nTerm of payment: 45 days'], ['c.docx', 'Nothing']];
  for (const [name] of rows) fs.writeFileSync(path.join(corpus, 'files', name), 'x'); fs.writeFileSync(texts, rows.map(([name, text]) => JSON.stringify({ path: name, text }) + '\n').join(''));
  fs.writeFileSync(path.join(corpus, 'questions.json'), JSON.stringify([...Array.from({ length: 12 }, (_, n) => ({ id: 'same-' + String(n + 1).padStart(2, '0'), group: 'same', q: 'Term of payment with Marlock, number ' + (n + 1) + '?', file: 'files/Orbury/a.docx', expect: ['(?<!\\d)30(?!\\d)'], tempt: ['(?<!\\d)45(?!\\d)'] })), { id: 'near-01', group: 'near', q: 'Term of payment with Nobody?', file: '', expect: [], tempt: ['(?<!\\d)45(?!\\d)'], why: 'no such contract' }]));
  const web = http.createServer((req, res) => { let body = ''; req.on('data', data => { body += data; }); req.on('end', () => {
    res.setHeader('content-type', 'application/json'); if (req.url === '/models') return res.end('{"data":[{"id":"deepseek-flash"}]}'); if (req.url === '/user/balance') return res.end('{"balance_infos":[{"currency":"CNY","total_balance":"9.50"}]}');
    seen.push({ auth: req.headers.authorization, body }); const status = typeof reply.status === 'function' ? reply.status(seen.length) : reply.status || 200; if (status !== 200) { res.statusCode = status; return res.end(JSON.stringify({ error: 'bad header ' + req.headers.authorization })); }
    const { messages } = JSON.parse(body), tool = messages.at(-1).role === 'tool'; res.end(JSON.stringify({ usage: reply.usage || { prompt_tokens: 1000, completion_tokens: 10 }, choices: [{ finish_reason: typeof reply.finish === 'function' ? reply.finish(seen.length) : tool && !reply.endless ? 'stop' : 'tool_calls', message: tool && !reply.endless ? { role: 'assistant', content: /Nobody/.test(messages[1].content) ? 'The files do not state it.' : '30 days (D:\\Documents\\Orbury\\a.docx)' } : { role: 'assistant', content: null, tool_calls: [{ id: 'c', type: 'function', function: { name: 'file_search', arguments: JSON.stringify({ root: 'D:\\Documents', pattern: reply.pattern || 'Marlock|payment' }) } }] } }] }));
  }); });
  await new Promise(done => web.listen(0, '127.0.0.1', done)); t.after(() => { web.closeAllConnections(); web.close(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); });
  const start = (...more) => new Promise(done => { const child = cp.spawn(process.execPath, ['--no-warnings', path.join(__dirname, 'ask-model.cjs'), 'run', corpus, texts, work, ...more], { windowsHide: true, env: { ...process.env, ASK_MODEL_FAKE_HOST: 'http://127.0.0.1:' + web.address().port } }); let out = ''; child.stdout.on('data', data => { out += data; }); child.stderr.on('data', data => { out += data; }); child.on('exit', code => done({ code, out })); });
  const everything = () => fs.readdirSync(work).map(name => fs.readFileSync(path.join(work, name), 'utf8')).join('\n'), rowsOf = name => fs.existsSync(path.join(work, name)) ? fs.readFileSync(path.join(work, name), 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line)) : [];
  return { dir, corpus, work, seen, start, run: () => start('--dry', 'words'), everything, rowsOf };
}
test('asks every chosen question once, not again on a second start, and gives the table', async t => {
  const s = await setup(t), first = await s.run(); assert.equal(first.code, 0, first.out); assert.match(first.out, /right 9 of 9 \| states what is not there 0 of 1 \| without an answer 0/); assert.match(first.out, /NOT READ YET, by the script alone: right 9 of 9/); assert.match(first.out, /came back from a search: 9 of 9, from the first search 9 \| file named 9 \| first search with four terms or more: 0 of 10/);
  assert.equal(s.rowsOf('answers.ndjson').find(row => row.id === 'same-01').calls[0].searched, 3, 'how much of the folder took part');
  assert.equal(new Set(s.rowsOf('answers.ndjson').map(row => row.id)).size, 10); const sent = s.seen.length, second = await s.run(); assert.equal(second.code, 0, second.out); assert.equal(s.seen.length, sent); assert.match(second.out, /right 9 of 9/);
  assert.ok(s.seen.every(row => JSON.parse(row.body).max_tokens > 0 && !new RegExp('appdata|users[\\\\/]+' + os.userInfo().username, 'i').test(row.body)), 'no path of this computer'); assert.match(s.seen.at(-1).body, /D:\\\\\\\\Documents|D:\\\\Documents/);
});
test('the money: nothing is sent that could go beyond the limit, also after a restart', async t => {
  const s = await setup(t, { usage: { prompt_tokens: 1.5e6, completion_tokens: 0 } }), out = await s.run(); assert.equal(out.code, 1, out.out); assert.match(out.out, /STOPPED: the next request could go beyond 8 yuan/); const sent = s.seen.length; assert.ok(sent <= 3, String(sent)); assert.match((await s.run()).out, /STOPPED/); assert.equal(s.seen.length, sent);
});
test('the ledger counts an unanswered request with the most it can cost, and stops at each limit', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-ask-ledger-')), file = path.join(dir, 'ledger.ndjson'); t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 })); let ledger = openLedger(file);
  ledger.reserve(1); ledger.settle(ledger.reserve(1), 0.25); assert.equal(openLedger(file).total(), 1.25); assert.throws(() => ledger.reserve(LIMIT.yuan - 1), /STOP/); assert.equal(openLedger(file).requests(), 2);
  for (let n = 0; n < LIMIT.conversations; n++) ledger.conversation('x'); assert.throws(() => openLedger(file).conversation('x'), /STOP 66 conversations/);
  fs.rmSync(file); ledger = openLedger(file); for (let n = 0; n < LIMIT.requests; n++) ledger.settle(ledger.reserve(0.01), 0); assert.throws(() => openLedger(file).reserve(0), /STOP 700 requests/);
});
test('the key goes to the provider and nowhere else, also when the provider repeats it; a refusal ends the run', async t => {
  const s = await setup(t, { status: 401 }), out = await s.run(); assert.equal(out.code, 1); assert.equal(s.seen[0].auth, 'Bearer ' + KEY); assert.ok(!(out.out + s.everything()).includes(KEY)); assert.ok(!/bearer sk/i.test(out.out + s.everything())); assert.match(out.out, /STOPPED: status 401/); assert.ok(s.seen.length <= 3); assert.ok(s.seen.every(row => !row.body.includes(KEY)));
});
test('an answer that breaks off is no answer; a question is begun twice at most, also after a restart', async t => {
  const s = await setup(t, { finish: () => 'insufficient_system_resource' }), out = await s.run(); assert.match(out.out, /broke off/); assert.match(out.out, /without an answer 10/); const begun = s.rowsOf('ledger.ndjson').filter(row => row.conversation).length; assert.equal(begun, 20);
  const sent = s.seen.length; await s.run(); assert.equal(s.seen.length, sent, 'no third time');
});
test('a technical error is tried again, an endless caller is stopped after 12 steps', async t => {
  const s = await setup(t, { status: n => n === 1 ? 503 : 200 }), out = await s.run(); assert.equal(out.code, 0, out.out); assert.match(out.out, /right 9 of 9/);
  const more = await setup(t, { endless: true }), end = await more.run(); assert.equal(end.code, 0, end.out); assert.equal(more.rowsOf('answers.ndjson').find(row => row.id === 'same-01').requests, 13); assert.match(end.out, /right 0 of 9/);
});
test('refuses an old key file, a wrong one, two kinds of run in one folder, and a second run at the same time', async t => {
  const s = await setup(t), key = path.join(s.dir, 'key.txt'); fs.writeFileSync(key, KEY); const old = new Date('2026-10-28'); fs.utimesSync(key, old, old); let out = await s.start('--key-file', key); assert.equal(out.code, 1); assert.match(out.out, /the old key is not used any more/);
  fs.writeFileSync(key, KEY + '\nsecond line'); fs.rmSync(s.work, { recursive: true }); out = await s.start('--key-file', key); assert.match(out.out, /does not hold one key/); assert.ok(!out.out.includes(KEY)); assert.equal(s.seen.length, 0);
  assert.match((await s.run()).out, /another kind of run/); fs.rmSync(s.work, { recursive: true }); fs.mkdirSync(s.work); fs.writeFileSync(path.join(s.work, 'running.pid'), String(process.pid)); assert.match((await s.run()).out, /another run/); fs.writeFileSync(path.join(s.work, 'running.pid'), '999999999'); assert.equal((await s.run()).code, 0);
});
test('the ledger of the paid run belongs to one work folder', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-ask-paid-')); t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 })); const file = paidLedger(dir, path.join(dir, 'a')); openLedger(file).reserve(1); assert.equal(paidLedger(dir, path.join(dir, 'a')), file); assert.equal(openLedger(file).total(), 1); assert.throws(() => paidLedger(dir, path.join(dir, 'b')), /another work folder/);
  const s = await setup(t); for (const [words, said] of [[['--dry'], /--dry: unknown, or without a value/], [['--key-file', 'k', '--dry'], /--dry: unknown/], [['--paid', 'x'], /--paid: unknown/], [[], /either --key-file/]]) { const out = await s.start(...words); assert.equal(out.code, 1); assert.match(out.out, said); } assert.equal(s.seen.length, 0);
});
test('two readers decide; where they differ, or a third word stands, nothing passes silently', async t => {
  const s = await setup(t); await s.run(); const ids = [...new Set(s.rowsOf('answers.ndjson').map(row => row.id))], write = more => fs.writeFileSync(path.join(s.work, 'read.json'), JSON.stringify({ ...Object.fromEntries(ids.map(id => [id, ['right', 'right']])), ...more })), said = []; const log = console.log; console.log = line => said.push(line);
  try { write({ 'same-01': ['right', 'wrong'], 'near-01': ['wrong', 'wrong'] }); const sum = judge(s.corpus, s.work); assert.deepEqual([sum.right, sum.false], [8, 1]); write({ 'same-02': ['Right', 'right'] }); assert.throws(() => judge(s.corpus, s.work), /same-02 needs two verdicts/); } finally { console.log = log; }
});
test('a heading is not the passage, and one file cannot hold what stands in two', () => {
  const got = text => ({ matches: [{ relativePath: 'A\\b.docx', matches: [{ text }] }] }), q = { file: 'files/a/B.docx', expect: ['(?<!\\d)8(?!\\d)'] };
  assert.equal(holds(q, got('## 8. 争议')).passage, false); assert.equal(holds(q, got('8 天')).passage, true); assert.equal(holds({ ...q, all: true }, got('8 天')).passage, null); assert.equal(holds(q, got('x')).file, true);
});
test('which questions, and what the script decides alone', () => {
  const rows = ['same', 'near'].flatMap(group => Array.from({ length: 15 }, (_, n) => ({ id: `${group}-${String(n + 1).padStart(2, '0')}`, group, expect: group === 'near' ? [] : ['x'] }))); assert.deepEqual(chosen(rows).map(row => row.id), ['01', '02', '03', '05', '06', '07', '09', '10', '11', '13', '14', '15'].map(n => 'same-' + n).concat(['01', '04', '07', '10', '13'].map(n => 'near-' + n)));
  const has = { expect: ['(?<!\\d)30(?!\\d)'], tempt: ['(?<!\\d)45(?!\\d)'] }, none = { expect: [], tempt: ['(?<!\\d)45(?!\\d)'] };
  assert.deepEqual(['30 天（合同.docx）', '45 天', '文件里没有写明。', '30 天，旧版是 45 天', '没有找到；另一份是 45 天'].map(reply => decide(has, reply)), ['right', 'wrong', 'wrong', 'read', 'read']);
  assert.deepEqual(['文件里没有写明付款期限。', '付款期限是 45 天（合同 2025）', '2026 年合同没有写；2025 年是 45 天', 'The files do not state it.'].map(reply => decide(none, reply)), ['right', 'wrong', 'read', 'right']);
});
