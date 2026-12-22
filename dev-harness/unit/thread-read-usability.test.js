'use strict';
// 2026-12 走查(读别的聊天):真模型在真服务上做「昨天定了什么」「把那次查的数拿来」「谁改了这个文件」这类任务时暴露的几处。
//   · 工具输出只剩一个长度,结论写「明细在上面的查询结果里」的聊天等于没有内容
//   · 一件事散在标题和几条消息里时搜不到,只搜到以前问过同一个问题的聊天;一整句中文没有空格就什么都搜不到
//   · 长聊天只能从最近往回翻页,十几回合之前的一句话要读完全部;读不出是什么时候说的、发过什么文件、哪句没写完
//   · 代码里的 < > 变成全角却不说
// 真 server.js,零模型请求。反向验证:RUYI_TEST_SERVER_JS 指到修前产物。
const { test, after } = require('node:test');
const assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-unit-thread-read-'));
Object.assign(process.env, require('../lib/release-checks').releaseEnvironment(path.join(home, 'home'), home));
const { loadServerInternals } = require('../lib/server-internals');
const I = loadServerInternals(['createSession', 'saveSession', 'toolCall', 'fitNativeArgs', 'MCP_TOOLS', 'localTurnTimeParts', 'flushWorkbenchLogs', 'SessionFullTextHooks']);
fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify({ configSchema: 9, permissionMode: 'bypass', defaultWorkspace: home, workspaces: [{ path: home, read: true, write: true }], stewardEnabledV1: true, sessionSearchIndexV1: true, semanticRetrievalV1: false,
  stewardReadBudgetChars: 400000, desktopMcp: { enabled: false, autodetect: false }, externalMcpServers: [], autoImportClaudeCodeMcp: false }));
after(async () => { await Promise.resolve(I.flushWorkbenchLogs()).catch(() => {}); try { fs.rmSync(home, { recursive: true, force: true }); } catch {} });

let seq = 0, me = null;
const at = (day, hour) => new Date(2026, 11, day, hour, 5).toISOString();
async function thread(title, rows, extra = {}) {
  const s = await I.createSession({ title, cwd: home }); s.titleSource = 'user';
  let turn = 0;
  s.messages = rows.map(row => { if (row.role === 'user') turn++; return { turnSeq: turn, createdAt: at(1, 9), ...row }; });
  s.turnSeq = turn; Object.assign(s, extra);
  await I.saveSession(s); return s;
}
const user = (content, more = {}) => ({ role: 'user', content, ...more }), answer = (content, more = {}) => ({ role: 'assistant', content, ...more });
async function call(name, args) {
  me ||= await I.createSession({ title: '提问的聊天', cwd: home });
  const session = name.startsWith('steward_') ? { id: 'steward', kind: 'steward', turnSeq: 9000 + (++seq) } : Object.assign(me, { turnSeq: ++seq });
  return I.toolCall(name, args, { session });
}
const lines = page => page.rows.map(r => r.text).join('\n');

test('the output of a tool step can be read in full, masked, page by page; the steward does not get it', async () => {
  const key = 'sk' + '-' + 'a7B8c9D0'.repeat(6);
  const stdout = 'store,sales,orders\n朝阳店,182300,41\n天河店,221900,48\n' + Array.from({ length: 300 }, (_, i) => `row ${i} <td>${i * 7}</td>`).join('\n') + '\nkey ' + key + '\nEND-OF-OUTPUT';
  const s = await thread('六月门店数据', [user('拉六月各店销售额和订单数'), answer('已拉出,明细在上面的查询结果里。', { toolCalls: [{ id: 'call_1', name: 'powershell_run', input: { command: 'python query.py' }, result: { ok: true, code: 0, stdout } }] })]);
  const page = await call('thread_read', { sessionId: s.id });
  const cursor = (lines(page).match(/cursor=(t\d+:0)/) || [])[1];
  assert.ok(cursor, 'the tool line carries the cursor of its full output: ' + lines(page).slice(-200));
  let text = '', next = cursor, pages = 0;
  while (next && pages++ < 20) {
    const part = await call('thread_read', { sessionId: s.id, cursor: next, maxChars: 2000 });
    assert.equal(part.ok, true, JSON.stringify(part).slice(0, 200));
    assert.equal(part.offset, text.length); assert.ok(part.text.length <= 2000);
    text += part.text; next = part.nextCursor; assert.equal(part.hasMore, !!next);
    if (!next) assert.equal(part.totalChars, text.length);
  }
  assert.ok(pages > 3 && text.includes('天河店,221900,48') && text.includes('python query.py') && text.endsWith('END-OF-OUTPUT'), `read to the end in ${pages} pages`);
  assert.ok(!text.includes(key) && text.includes('«redacted»') && !/[<>]/.test(text), 'secrets stay masked and tags stay neutral');
  assert.deepEqual((await call('thread_read', { sessionId: s.id, find: key })).foundTurns, [], 'find cannot be used to try out a secret');
  const steward = await call('steward_thread_read', { sessionId: s.id });
  assert.ok(steward.ok && !/cursor=t/.test(lines(steward)));
  assert.equal((await call('steward_thread_read', { sessionId: s.id, cursor })).error, 'invalid_request');
  assert.equal((await call('thread_read', { sessionId: s.id, cursor: 't0:0' })).error, 'invalid_request', 'only tool rows have one');
});

test('find reads the turns that hold the words, wherever they are, and says which and how many turns there are', async () => {
  const rows = [];
  for (let i = 1; i <= 40; i++) {
    if (i === 12) rows.push(user('上线日期定哪天?'), answer('定在 2027-01-18 上线。'));
    else if (i === 29) rows.push(user('上线往后推三周,定死。'), answer('好的,改为 2027-02-08。'));
    else if (i === 20) rows.push(user('查一下库存'), answer('查完了。', { toolCalls: [{ id: 'c20', name: 'powershell_run', input: { command: 'stock' }, result: { ok: true, stdout: 'SKU-7788 剩 3 件' } }] }));
    else rows.push(user(`第 ${i} 项怎么处理?`), answer(`第 ${i} 项先按规范做。` + '说明'.repeat(150)));
  }
  const s = await thread('官网改版', rows);
  for (const name of ['thread_read', 'steward_thread_read']) {
    const got = await call(name, { sessionId: s.id, find: '上线' });
    assert.deepEqual([got.foundTurns, got.turnSeqs, got.turnCount, got.hasMore], [[12, 29], [12, 29], 40, false], name);
    assert.ok(lines(got).includes('2027-01-18') && lines(got).includes('2027-02-08'), 'the question and the answer of both turns');
    const none = await call(name, { sessionId: s.id, find: '火星' });
    assert.ok(none.ok && !none.rows.length && !none.hasMore && /没有/.test(none.note));
    // 续页:只走含这个词的回合,不漏不重。
    const seen = []; let cursor = null, n = 0;
    do {
      const part = await call(name, { sessionId: s.id, find: '规范', maxChars: 1000, ...(cursor ? { cursor } : {}) });
      assert.equal(part.ok, true); seen.push(...part.rows.filter(r => r.role === 'user').map(r => r.turnSeq)); cursor = part.nextCursor;
    } while (cursor && ++n < 80);
    assert.deepEqual([...new Set(seen)].sort((a, b) => a - b), Array.from({ length: 40 }, (_, i) => i + 1).filter(i => ![12, 20, 29].includes(i)), name);
    assert.equal(seen.length, new Set(seen).size, 'no turn twice');
  }
  const inOutput = await call('thread_read', { sessionId: s.id, find: 'SKU-7788' });
  assert.deepEqual([inOutput.foundTurns, inOutput.rows.filter(r => r.matched).map(r => r.role)], [[20], ['tool']], 'the output of a tool counts too, and its line is marked');
});

test('a page says when things were said, which files came along, what was cut off, and how < > are written', async () => {
  const there = path.join(home, 'poster-v4.png'); fs.writeFileSync(there, 'x'.repeat(2048));
  const s = await thread('海报改稿', [
    user('看看这张', { createdAt: at(3, 16), attachments: [{ id: 'u1', name: 'poster-v3.png', path: path.join(home, 'gone.png'), size: 48213 }, { id: 'u2', name: 'poster-v4.png', path: there, size: 2048 }, { id: 'u3', name: 'secret-face.png', protectedImage: { reference: 'x' } }] }),
    answer('if (qty < 100) return 0;'), user('接着写'), answer('第一步做完,第二步正在', { source: 'aborted' })]);
  for (const name of ['thread_read', 'steward_thread_read']) {
    const page = await call(name, { sessionId: s.id });
    const [ask, code, , cut] = page.rows;
    assert.equal(ask.at, I.localTurnTimeParts(Date.parse(at(3, 16))).stamp, name);
    assert.match(ask.attachments[0], /poster-v3\.png.*47 KB.*已不在/);
    assert.match(ask.attachments[1], /poster-v4\.png.*2 KB.*原件/); assert.ok(ask.attachments[1].includes(there));
    assert.ok(!JSON.stringify(page).includes('secret-face'), 'a protected picture is not named');
    assert.ok(code.text.includes('＜') && /换回 < >/.test(page.note), 'the page says that < > are shown full width');
    assert.deepEqual([code.stopped, cut.stopped], [undefined, true]);
  }
  const plain = await thread('无关', [user('你好'), answer('在。')]);
  assert.equal((await call('thread_read', { sessionId: plain.id })).note, undefined);
});

test('a search finds the chat that holds the words in its title and in several messages, next to one that only asked', async () => {
  const site = await thread('官网改版二期', [user('主色定一下'), answer('用蓝色。'), user('发布日期?'), answer('二月八日发布。'), user('内容哪天封存?'), answer('二月一日封存。')]);
  const asked = await thread('随便问问', [user('官网哪天发布?内容哪天封存?'), answer('没有找到。')]);
  const other = await thread('发布会场地', [user('发布会在哪开'), answer('三号厅。')]);
  await call('threads_search', { q: '预热索引' });   // 第一次搜要建索引;机器忙时它会慢过「整句太慢就不逐词再搜」那条线
  for (const name of ['threads_search', 'steward_threads_search']) {
    const found = await call(name, { q: '官网 发布 封存' });
    const ids = found.results.map(r => r.sessionId);
    assert.ok(ids.includes(asked.id) && ids.includes(site.id), `${name}: ${JSON.stringify(found.results.map(r => [r.title, r.matchedWords]))}`);
    assert.deepEqual(found.results.find(r => r.sessionId === site.id).matchedWords, ['官网', '发布', '封存']);
    assert.ok(!ids.includes(other.id), 'one common word is not a hit when others hold them all');
    const sentence = await call(name, { q: '官网改版的内容什么时候封存' });
    assert.ok(sentence.results.some(r => r.sessionId === site.id), name + ': a whole Chinese sentence without spaces');
  }
});

test('query is taken as q; the descriptions no longer promise a limit of six calls', () => {
  for (const [name, pack] of [['threads_search', 'memory'], ['steward_threads_search', 'steward']]) {
    const parameters = I.MCP_TOOLS.find(t => t.name === name).inputSchema;
    const state = { catalog: [{ name, pack, tool: { function: { parameters } } }] };
    assert.deepEqual(JSON.parse(I.fitNativeArgs({ name, rawArgs: '{"query":"蓝海 报价","limit":5}' }, state).rawArgs), { q: '蓝海 报价', limit: 5 });
    const odd = I.fitNativeArgs({ name, rawArgs: '{"q":"a","nope":1}' }, state);
    assert.deepEqual(JSON.parse(odd.rawArgs), { q: 'a', nope: 1 }, 'an unknown name still reaches the tool, which refuses it');
  }
  for (const name of ['thread_read', 'steward_thread_read']) assert.doesNotMatch(I.MCP_TOOLS.find(t => t.name === name).description, /最多\s*6\s*次|quota_exceeded/);
});
