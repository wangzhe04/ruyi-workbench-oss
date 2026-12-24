'use strict';
// The brakes of the paid run, against a stand-in on this computer: node --test dev-harness/library/gate.test.cjs
const { test } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path'), http = require('node:http'), cp = require('node:child_process');
const { Library } = require('./library-worker.cjs'), { decide, libraryWay } = require('./gate.cjs'), KEY = 'sk-fixture-' + 'a1b2c3d4'.repeat(3);
async function setup(t, { usage = { prompt_tokens: 1000, completion_tokens: 10 }, status = 200 } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-gate-')), work = path.join(dir, 'work'), corpus = path.join(dir, 'corpus'), key = path.join(dir, 'key.txt'), seen = []; fs.mkdirSync(work); fs.mkdirSync(corpus); fs.writeFileSync(key, KEY + '\r\n');
  const library = new Library(path.join(work, 'index.sqlite')); library.put({ path: 'a.txt', text: 'Zahlungsziel 30 Tage' }); library.close(); fs.writeFileSync(path.join(corpus, 'questions.json'), JSON.stringify(Array.from({ length: 12 }, (_, n) => ({ id: 'same-' + n, group: 'same', q: 'Zahlungsziel?', expect: ['30'], tempt: [] }))));
  const web = http.createServer((req, res) => { let body = ''; req.on('data', data => { body += data; }); req.on('end', () => { res.setHeader('content-type', 'application/json'); if (req.url === '/models') return res.end('{"data":[{"id":"deepseek-flash"}]}'); if (req.url === '/user/balance') return res.end('{"balance_infos":[{"currency":"CNY","total_balance":"9.50"}]}');
    seen.push({ auth: req.headers.authorization, body }); if (status !== 200) { res.statusCode = status; return res.end(JSON.stringify({ error: 'bad header ' + req.headers.authorization })); } const messages = JSON.parse(body).messages; res.end(JSON.stringify({ usage, choices: [{ message: messages.at(-1).role === 'tool' ? { role: 'assistant', content: '30 Tage (a.txt)' } : { role: 'assistant', content: null, tool_calls: [{ id: 'c', type: 'function', function: { name: 'library_search', arguments: '{"queries":["Zahlungsziel"]}' } }] } }] })); }); });
  await new Promise(done => web.listen(0, '127.0.0.1', done)); t.after(() => { web.closeAllConnections(); web.close(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); });
  const run = (...more) => new Promise(done => { const child = cp.spawn(process.execPath, ['--no-warnings', path.join(__dirname, 'gate.cjs'), 'ask', corpus, work, '--way', 'library', '--paid', '--key-file', key, '--fake-host', 'http://127.0.0.1:' + web.address().port, ...more], { windowsHide: true }); let out = ''; child.stdout.on('data', data => { out += data; }); child.stderr.on('data', data => { out += data; }); child.on('exit', code => done({ code, out })); });
  const everything = () => fs.readdirSync(work).filter(name => !/sqlite/.test(name)).map(name => fs.readFileSync(path.join(work, name), 'utf8')).join('\n'), lines = name => fs.existsSync(path.join(work, name)) ? fs.readFileSync(path.join(work, name), 'utf8').split('\n').filter(Boolean).length : 0;
  return { run, seen, work, everything, lines };
}
test('stops at 360 conversations, counts on after a restart, and does not ask an answered question twice', async t => {
  const s = await setup(t); fs.writeFileSync(path.join(s.work, 'paid.ndjson'), '{}\n'.repeat(355)); const first = await s.run('--first', '3'); assert.equal(first.code, 0, first.out); assert.equal(s.lines('paid.ndjson'), 358); assert.match(first.out, /paid so far: 358 of 360/);
  const second = await s.run(); assert.equal(second.code, 1); assert.match(second.out, /STOPPED: the limit of 360/); assert.equal(s.lines('paid.ndjson'), 360); const ids = fs.readFileSync(path.join(s.work, 'answers.ndjson'), 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line).id); assert.equal(new Set(ids).size, ids.length); assert.equal(ids.length, 5);
  const sent = s.seen.length; await s.run(); assert.equal(s.seen.length, sent, 'nothing goes out any more');
  const other = await setup(t), shared = await other.run('--ledger', path.join(s.work, 'paid.ndjson')); assert.match(shared.out, /STOPPED: the limit of 360/); assert.equal(other.seen.length, 0, 'another folder with the same count');
});
test('stops when about 30 yuan are spent, also over several runs', async t => {
  const s = await setup(t, { usage: { prompt_tokens: 3e6, completion_tokens: 0 } }); const out = await s.run('--first', '1'); assert.equal(out.code, 0, out.out); const next = await s.run(); assert.match(next.out, /STOPPED: about 30 yuan/); assert.ok(s.lines('paid.ndjson') < 12, next.out);
});
test('the key goes to the provider and nowhere else, also when the provider repeats it', async t => {
  const s = await setup(t, { status: 401 }), out = await s.run('--first', '6'); assert.equal(s.seen[0].auth, 'Bearer ' + KEY); assert.ok(!out.out.includes(KEY) && !s.everything().includes(KEY), out.out); assert.ok(!/bearer sk/i.test(out.out + s.everything())); assert.match(out.out, /STOPPED: status 401/); assert.ok(s.seen.every(row => !row.body.includes(KEY)));
});
test('reading around a passage goes the whole way to the index and back', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-gate-r-')), library = new Library(path.join(dir, 'index.sqlite')); library.put({ path: 'a.md', text: '# A\nerstes\n# B\nzweites\n# C\ndrittes' }); library.close(); t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));
  const side = libraryWay(dir); await side.start(); const run = side.conversation(), found = await run('library_search', { queries: ['zweites'] }); assert.equal(found.passages[0].ref, 'L1'); const more = await run('library_read', { ref: 'L1', before: 1, after: 0 }); assert.match(more.text, /erstes[^]*zweites/); assert.ok(!/drittes/.test(more.text));
  assert.equal((await run('library_read', { ref: 'L9' })).ok, false); assert.equal((await side.conversation()('library_read', { ref: 'L1' })).ok, false, 'a number of another conversation means nothing'); await side.end();
});
test('what the script decides alone', () => {
  const has = { expect: ['(?<!\\d)30(?!\\d)'], tempt: ['(?<!\\d)45(?!\\d)'] }, none = { expect: [], tempt: ['(?<!\\d)45(?!\\d)'] };
  assert.deepEqual(['30 天（合同.docx）', '45 天', '文件里没有写明。', '30 天，旧版是 45 天'].map(reply => decide(has, reply)), ['right', 'wrong value', 'missed', 'read']);
  assert.deepEqual(['文件里没有写明付款期限。', '付款期限是 45 天（合同 2025）', '2026 年合同没有写；2025 年是 45 天', 'The files do not state it.'].map(reply => decide(none, reply)), ['right', 'false', 'read', 'right']);
});
